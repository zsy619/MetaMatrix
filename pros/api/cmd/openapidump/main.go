// openapidump 把 OpenAPI 文档导出成 JSON 快照。
//
// 用途：docs/openapi/base-openapi.json 是前端类型生成（npm run gen:api）的
// 离线输入。以前这份快照靠手工维护，已经比代码旧了很多（缺 19 个方法），
// 这里改成「一条命令重新生成」，避免再次漂移。
//
// 用法：
//   cd pros/api && go run ./cmd/openapidump > ../../docs/openapi/base-openapi.json
package main

import (
	"encoding/json"
	"fmt"
	"os"

	"metamatrix/api/internal/api"
)

func main() {
	doc := api.BuildOpenAPI()
	data, err := json.Marshal(doc)
	if err != nil {
		fmt.Fprintf(os.Stderr, "序列化 OpenAPI 失败: %v\n", err)
	os.Exit(1)
	}
	os.Stdout.Write(data)
	os.Stdout.Write([]byte("\n"))
}
