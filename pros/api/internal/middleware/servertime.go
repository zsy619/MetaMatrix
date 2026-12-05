package middleware

import (
	"context"
	"strconv"
	"time"

	"github.com/cloudwego/hertz/pkg/app"
)

// ServerTime 在每个响应上带回服务端时间（Unix 毫秒）。
//
// 为什么要专门加这个头：有些数据会**随文档同步给所有协作者**，
// 面板正文版本记录就是其中之一（存在画布 JSON 的 editorRevisionsByPanelId）。
// 如果这些数据里的时间戳用客户端 Date.now() 写，
// 时钟偏快的机器就会把时间戳写进未来，排序错乱、显示失真，
// 而且这份污染会同步到所有人的文档里。
//
// 客户端拿这个头校准自己的时钟，写出去的时间戳就是服务端口径。
func ServerTime() app.HandlerFunc {
	return func(ctx context.Context, c *app.RequestContext) {
		c.Next(ctx)
		c.Response.Header.Set("X-Server-Time", strconv.FormatInt(time.Now().UnixMilli(), 10))
	}
}
