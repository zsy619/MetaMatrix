package service

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
)

// 文档 payload 的 schema 版本链。
//
// kb_documents.schema_version 这列早就存在，但保存路径不认识 payload 里的
// schemaVersion：旧文档不会被迁移，更新的结构也可以直接覆盖旧文档。
// 这里把「能读到哪一版、怎么逐级升上来、更新的版本拒绝落库」立成一条链。
//
// 上限不是 1。画布模板已经在用 2（Y 模型，pros/web/src/types/canvas.ts
// 与 templates/y-model-v1.json）。1 和 2 是两种现网可读形状，不是「1 迁移后变成 2」。
// 空迁移链不能把 1 改写成 2，否则客户端会以为结构已经升过级。
// 高于上限的 payload 拒绝写入；读路径只告警，老文档继续能打开。

// CurrentPayloadSchemaVersion 是本进程能原样读写的最高 payload 版本。
const CurrentPayloadSchemaVersion = 2

// ErrSchemaTooNew 表示客户端 payload 比本服务认识的结构更新。
// 拒绝落库，避免新结构覆盖旧文档后无法再读。
var ErrSchemaTooNew = errors.New("document schema is newer than this server")

// payloadMigration 把 schema N 升到 N+1，并就地修改对象。
type payloadMigration func(map[string]any) error

// payloadMigrations 的键是迁移前的版本。当前没有结构演进，链是空的。
// 登记 migrations[1] 之后，版本 1 的文档会在下一次保存时升到 2。
var payloadMigrations = map[int]payloadMigration{}

// normalizePayloadSchema 校验 payload，并在有迁移函数时逐级升级。
//
// 没有实际迁移时返回原始字节，避免重排 JSON 让哈希变化、把一次元数据保存变成内容变更。
// 版本号：字段缺失或 JSON null 视为 1；非整数、<1 视为 ErrValidation；高于上限视为 ErrSchemaTooNew。
func normalizePayloadSchema(data []byte) ([]byte, int, error) {
	if len(bytes.TrimSpace(data)) == 0 || bytes.Equal(bytes.TrimSpace(data), []byte("null")) {
		return nil, 0, ErrValidation
	}
	var raw any
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, 0, ErrValidation
	}
	obj, ok := raw.(map[string]any)
	if !ok {
		// 非对象没有 schemaVersion 字段，按版本 1 放行，不改字节。
		return data, 1, nil
	}
	version, changed, err := migratePayload(obj, payloadMigrations, CurrentPayloadSchemaVersion)
	if err != nil {
		return nil, 0, err
	}
	if !changed {
		return data, version, nil
	}
	out, err := json.Marshal(obj)
	if err != nil {
		return nil, 0, err
	}
	return out, version, nil
}

// migratePayload 把对象升到 ceiling。没有对应迁移函数时停在原版本（仍可读）。
// changed 表示对象被迁移函数改写过，调用方需要重新序列化。
func migratePayload(obj map[string]any, migrations map[int]payloadMigration, ceiling int) (int, bool, error) {
	version, err := payloadSchemaVersion(obj)
	if err != nil {
		return 0, false, err
	}
	if version > ceiling {
		return version, false, fmt.Errorf("%w: payload schemaVersion %d, server supports up to %d", ErrSchemaTooNew, version, ceiling)
	}
	changed := false
	for version < ceiling {
		fn, ok := migrations[version]
		if !ok {
			break
		}
		if err := fn(obj); err != nil {
			return version, changed, err
		}
		version++
		obj["schemaVersion"] = version
		changed = true
	}
	return version, changed, nil
}

// payloadSchemaVersion 读取对象上的 schemaVersion。
func payloadSchemaVersion(obj map[string]any) (int, error) {
	raw, ok := obj["schemaVersion"]
	if !ok || raw == nil {
		return 1, nil
	}
	switch v := raw.(type) {
	case float64:
		if math.IsNaN(v) || math.IsInf(v, 0) || v != math.Trunc(v) {
			return 0, ErrValidation
		}
		if v < 1 || v > float64(math.MaxInt) {
			return 0, ErrValidation
		}
		return int(v), nil
	case json.Number:
		i, err := v.Int64()
		if err != nil || i < 1 || i > int64(math.MaxInt) {
			return 0, ErrValidation
		}
		return int(i), nil
	default:
		return 0, ErrValidation
	}
}

// notePayloadSchema 在读路径上检查版本：更新或非法只打日志，不阻断打开。
func notePayloadSchema(data []byte, where string) {
	if len(bytes.TrimSpace(data)) == 0 {
		return
	}
	if _, _, err := normalizePayloadSchema(data); err != nil {
		log.Printf("doc schema %s: %v", where, err)
	}
}
