package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"
	"time"

	"metamatrix/api/internal/ai"
	"metamatrix/api/internal/api"
	"metamatrix/api/internal/base"
	"metamatrix/api/internal/config"
	"metamatrix/api/internal/db"
	"metamatrix/api/internal/handler"
	"metamatrix/api/internal/mail"
	"metamatrix/api/internal/media"
	"metamatrix/api/internal/middleware"
	"metamatrix/api/internal/service"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/app/server"
	"github.com/hertz-contrib/cors"
)

func main() {
	cfg := config.Load()

	gdb, err := db.ConnectWithPool(cfg.DatabaseURL, db.PoolOptions{
		MaxOpenConns:       cfg.DBMaxOpenConns,
		MaxIdleConns:       cfg.DBMaxIdleConns,
		ConnMaxLifetimeMin: cfg.DBConnMaxLifetimeMin,
		ConnMaxIdleMin:     cfg.DBConnMaxIdleMin,
	})
	if err != nil {
		log.Fatalf("db connect: %v", err)
	}
	if err := db.AutoMigrate(gdb); err != nil {
		log.Fatalf("migrate: %v", err)
	}
	// 内置文档模板：飞书模板中心的最小可用集，幂等写入。
	if err := service.SeedBuiltinTemplates(gdb); err != nil {
		log.Printf("seed builtin templates warning: %v", err)
	}

	// 活动日志（登录、退出、写操作）落库。
	activitySvc := service.NewActivityService(gdb)
	authSvc := service.NewAuthService(gdb, cfg.JWTSecret, service.NewCaptchaService(cfg.CaptchaTTL, cfg.CaptchaDebug))
	docSvc := service.NewDocumentsService(gdb)
	projSvc := service.NewProjectsService(gdb)
	dirSvc := service.NewDirectoryService(gdb)
	knSvc := service.NewKnowledgeService(gdb)
	// 外部模型可选：没配 AI_API_KEY 时知识库走本地降级实现。
	aiClient := ai.New(ai.Config{
		BaseURL:        cfg.AI.BaseURL,
		APIKey:         cfg.AI.APIKey,
		Model:          cfg.AI.Model,
		EmbeddingModel: cfg.AI.EmbeddingModel,
	})
	knSvc.SetAIClient(aiClient)
	// 飞书开放平台凭证：知识空间导入与群机器人通知共用同一套应用配置。
	knSvc.ConfigureFeishu(cfg.FeishuAppID, cfg.FeishuAppSecret, os.Getenv("FEISHU_WEBHOOK_URL"), os.Getenv("FEISHU_BASE_URL"))
	authH := handler.NewAuthHandler(authSvc, service.NewAttemptLimiter(cfg.LoginWindow, cfg.LoginPairLimit, cfg.LoginIPLimit), handler.AuthOptions{
		DebugAll:      cfg.CaptchaDebug,
		DebugLoopback: cfg.CaptchaDebugLoopback,
		Activity:      activitySvc,
	})
	logsH := handler.NewLogsHandler(activitySvc)

	// 出站邮件通道。厂商无关：任何 SMTP 服务只需改配置。
	// 未配置且非生产环境时退回日志通道，验证码会打到 API 日志里，
	// 这样本地开发可以跑通完整流程而不需要真的发信。
	mailSender, mailDesc := mail.ResolveSender(mail.Config{
		Mode:     cfg.Mail.Mode,
		Host:     cfg.Mail.Host,
		Port:     cfg.Mail.Port,
		Username: cfg.Mail.Username,
		Password: cfg.Mail.Password,
		From:     cfg.Mail.From,
		FromName: cfg.Mail.FromName,
		Insecure: cfg.Mail.Insecure,
		Timeout:  cfg.Mail.Timeout,
	})
	log.Printf("MetaMatrix mail transport: %s", mailDesc)
	knSvc.SetMailSender(mailSender)

	resetSvc := service.NewPasswordResetService(gdb, mailSender, service.PasswordResetOptions{
		Limits: service.ResetLimits{
			PerAddressCooldown: cfg.PasswordReset.Cooldown,
			PerAddressHourly:   cfg.PasswordReset.HourlyPerAddress,
			PerAddressDaily:    cfg.PasswordReset.DailyPerAddress,
			PerIPHourly:        cfg.PasswordReset.HourlyPerIP,
		},
		TTL:         cfg.PasswordReset.CodeTTL,
		MaxAttempts: cfg.PasswordReset.MaxAttempts,
		AppName:     "元矩阵 MetaMatrix",
		// 只有日志通道才允许把验证码放进响应体，真实发信时绝不能回传。
		RevealCode: cfg.PasswordReset.RevealCode && mailDesc == "log",
	})
	resetH := handler.NewPasswordResetHandler(resetSvc, handler.PasswordResetOptions{
		UnknownEmailMode: cfg.PasswordReset.UnknownEmailMode,
		RevealCode:       cfg.PasswordReset.RevealCode && mailDesc == "log",
		Cooldown:         cfg.PasswordReset.Cooldown,
	})

	docH := handler.NewDocumentsHandler(docSvc)
	docH.SetKnowledge(knSvc)
	projH := handler.NewProjectsHandler(projSvc)
	dirH := handler.NewDirectoryHandler(dirSvc)
	presenceStore, presenceBus, presenceCloser, presenceBackend := service.ResolvePresence(gdb, cfg.RedisURL)
	if presenceCloser != nil {
		defer presenceCloser()
	}
	knSvc.SetPresenceStore(presenceStore)
	log.Printf("MetaMatrix presence backend: %s (REDIS_URL empty or unreachable stays same-instance; redis is not document persistence)", presenceBackend)
	knH := handler.NewKnowledgeHandler(knSvc, cfg.JWTSecret)
	aiBuildH := handler.NewAiBuildHandler(knSvc)
	aiWriteH := handler.NewAiWriteHandler(aiClient)
	collabH := handler.NewCollabHandler(service.NewCollabService(gdb, knSvc.PresenceStore()), cfg.JWTSecret)
	collabH.SetBus(presenceBus)
	auditH := handler.NewDocAuditHandler(service.NewDocAuditService(gdb), cfg.JWTSecret)
	blockH := handler.NewDocBlockHandler(service.NewDocBlockService(gdb), cfg.JWTSecret)
	// 多维表格 Base Engine：独立领域（表/字段/记录/视图/公式/事件），
	// 与富文本文档引擎解耦，只共享用户、空间权限与审计。
	baseSvc := base.NewService(gdb)
	baseH := base.NewHandler(baseSvc)
	// 配置包签名密钥由 JWT_SECRET 派生（不新增配置项），导出即签名、导入即校验。
	baseSvc.SetBundleSigningKey(cfg.JWTSecret)
	baseSvc.StartOutboxPublisher(context.Background())
	// 每日按天重算 TODAY() 这类时间敏感公式（配合查询时的惰性补算）。
	baseSvc.StartDailyTimeRecalc(context.Background())
	// 幂等记录清理调度：过期键定期清掉，避免唯一索引无限膨胀。
	baseSvc.StartIdempotencyPurge(context.Background())
	// 异步导入任务 worker：大批量导入不阻塞 HTTP 请求，进度可轮询、可取消。
	baseSvc.StartImportJobWorker(context.Background())
	// 后台维护：操作审计归档、事件发件箱清理与死信治理、导入任务清理。
	baseSvc.SetMaintenanceConfig(base.MaintenanceConfig{
		OperationLogKeepDays: cfg.BaseOperationLogKeepDays,
		OutboxKeepDays:       cfg.BaseOutboxKeepDays,
		OutboxDeadKeepDays:   cfg.BaseOutboxDeadKeepDays,
		OutboxMaxRetries:     cfg.BaseOutboxMaxRetries,
		ImportJobKeepDays:    cfg.BaseImportKeepDays,
	})
	baseSvc.StartMaintenance(context.Background())

	// 历史版本保留条数可配置（111）。
	service.VersionKeep = cfg.KnowledgeVersionKeep
	// 回收站自动清理：超期节点由定时任务清除（073）。
	go func() {
		ticker := time.NewTicker(6 * time.Hour)
		defer ticker.Stop()
		for range ticker.C {
			if purged, err := knSvc.PurgeAllExpiredTrash(cfg.KnowledgeTrashKeepDays); err != nil {
				log.Printf("knowledge trash purge failed: %v", err)
			} else if purged > 0 {
				log.Printf("knowledge trash purge: %d nodes removed", purged)
			}
		}
	}()
	blobs, blobNote := media.ResolveBlobBackend(cfg.MediaRoot, media.ObjectConfig{
		Mode:      cfg.MediaObject.Mode,
		Endpoint:  cfg.MediaObject.Endpoint,
		Bucket:    cfg.MediaObject.Bucket,
		Region:    cfg.MediaObject.Region,
		AccessKey: cfg.MediaObject.AccessKey,
		SecretKey: cfg.MediaObject.SecretKey,
		Prefix:    cfg.MediaObject.Prefix,
		UseSSL:    cfg.MediaObject.UseSSL,
	})
	log.Printf("media storage: %s", blobNote)
	mediaSvc := &media.Service{
		Store:  media.NewGormStore(gdb),
		Blobs:  blobs,
		Root:   cfg.MediaRoot,
		Secret: cfg.MediaSignSecret,
		// Office 1:1 预览用的转换器；没有就回落到浏览器端简化预览。
		OfficeSoffice: cfg.OfficeSofficePath,
		Feishu: media.FeishuCreds{
			AppID:     cfg.FeishuAppID,
			AppSecret: cfg.FeishuAppSecret,
			BlockID:   cfg.FeishuBlockID,
		},
	}
	mediaH := handler.NewMediaHandler(mediaSvc)
	// 知识库飞书文件导入写入同一套个人附件库。
	knSvc.SetMediaLibrary(mediaSvc)
	service.RestoreMediaPolicies(gdb)
	service.StartKBBackupScheduler(gdb, knSvc, "")

	// 过期分片不能等用户再次访问才回收：启动先清一次，之后每小时扫描。
	// 单个损坏会话的错误由 CleanupExpiredChunks 汇总；这里记录告警而继续服务，
	// 避免不可信的磁盘内容让整站无法启动。关闭 Spin 后取消后台 goroutine。
	if err := mediaSvc.CleanupExpiredChunks(); err != nil {
		log.Printf("media chunk startup cleanup warning: %v", err)
	}
	chunkCleanupCtx, stopChunkCleanup := context.WithCancel(context.Background())
	defer stopChunkCleanup()
	go func() {
		ticker := time.NewTicker(time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-ticker.C:
				if err := mediaSvc.CleanupExpiredChunks(); err != nil {
					log.Printf("media chunk periodic cleanup warning: %v", err)
				}
			case <-chunkCleanupCtx.Done():
				return
			}
		}
	}()

	h := server.Default(
		server.WithHostPorts(fmt.Sprintf(":%d", cfg.Port)),
	)
	// WebSocket 劫持后不能把连接放回池里，否则升级后的协同通道会被回收。
	h.NoHijackConnPool = true

	h.Use(middleware.SecurityHeaders())
	h.Use(middleware.AccessLog())
	// 每个响应带回服务端时间：客户端据此校准时钟，
	// 避免把本机时钟偏移写进会随文档同步的共享数据。
	h.Use(middleware.ServerTime())
	// 写操作留痕：只记方法、路径与结果，不记请求体。
	h.Use(middleware.ActivityLog(activitySvc))
	h.Use(cors.New(cors.Config{
		AllowOrigins: middleware.ParseCORSOrigins(os.Getenv("CORS_ORIGINS")),
		AllowMethods: []string{"GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"},
		AllowHeaders: []string{"Origin", "Content-Type", "Authorization", "Accept", "X-Request-Id"},
		ExposeHeaders: []string{
			"Content-Length",
			"X-Request-Id",
			"X-Server-Time",
			"X-Total-Count",
			"X-Has-More",
			"X-Limit",
			"X-Offset",
			"Cache-Control",
			"Retry-After",
		},
		AllowCredentials: true,
		MaxAge:           12 * time.Hour,
	}))

	h.GET("/health", func(ctx context.Context, c *app.RequestContext) {
		status := "ok"
		code := http.StatusOK
		if sqlDB, err := gdb.DB(); err != nil {
			status = "degraded"
			code = http.StatusServiceUnavailable
		} else {
			pingCtx, cancel := context.WithTimeout(ctx, 300*time.Millisecond)
			err = sqlDB.PingContext(pingCtx)
			cancel()
			if err != nil {
				status = "degraded"
				code = http.StatusServiceUnavailable
			}
		}
		snap := middleware.Snapshot()
		c.JSON(code, map[string]interface{}{
			"status":        status,
			"uptimeSeconds": snap.UptimeSeconds,
			"requests":      snap.Requests,
			"auth":          snap.Auth,
		})
	})
	h.GET("/metrics", func(ctx context.Context, c *app.RequestContext) {
		c.SetContentType("text/plain; version=0.0.4; charset=utf-8")
		c.String(http.StatusOK, middleware.PrometheusText(fmt.Sprintf(
			"# HELP metamatrix_audit_write_failures_total Activity log writes that failed at least once.\n"+
				"# TYPE metamatrix_audit_write_failures_total counter\n"+
				"metamatrix_audit_write_failures_total %d",
			service.AuditWriteFailures(),
		)))
	})

	h.POST("/auth/register", authH.Register)
	h.POST("/auth/login", authH.Login)
	h.GET("/auth/captcha", authH.Captcha)
	h.GET("/auth/me", middleware.AuthRequired(cfg.JWTSecret), authH.Me)
	h.POST("/auth/refresh", middleware.AuthRequired(cfg.JWTSecret), authH.Refresh)
	h.POST("/auth/password", middleware.AuthRequired(cfg.JWTSecret), authH.ChangePassword)
	h.POST("/auth/logout", middleware.AuthRequired(cfg.JWTSecret), authH.Logout)

	// 密码重置。这三个端点是公开的：用户此时还没有登录态，
	// 邮箱验证码本身就是唯一的身份凭证。
	h.POST("/auth/password-reset/request", resetH.Request)
	h.POST("/auth/password-reset/verify", resetH.Verify)
	h.POST("/auth/password-reset/confirm", resetH.Confirm)

	docs := h.Group("/documents", middleware.AuthRequired(cfg.JWTSecret))
	{
		docs.POST("", docH.Create)
		docs.GET("", docH.List)
		docs.POST("/batch", docH.Batch)
		// Static paths before :id
		docs.GET("/search", docH.Search)
		docs.GET("/stats", docH.Stats)
		docs.GET("/backup", docH.Backup)
		docs.POST("/backup", docH.RestoreBackup)
		docs.GET("/ai-corpus", docH.AICorpus)
		docs.GET("/:id", docH.Get)
		docs.GET("/:id/export", docH.Export)
		docs.PUT("/:id", docH.Update)
		// 超过网关请求体上限的整篇保存，拆成小于 8MB 的分片再组装。
		docs.POST("/:id/save-chunks", docH.PrepareSaveChunk)
		docs.POST("/:id/save-chunks/:uploadId/part", docH.PutSaveChunk)
		docs.POST("/:id/save-chunks/:uploadId/finish", docH.FinishSaveChunk)
		// 块级增量保存：只传变更块，服务端在已存原文上做区间替换。
		docs.PATCH("/:id/blocks", docH.PatchBlocks)
		docs.PATCH("/:id/title", docH.Rename)
		docs.PATCH("/:id/icon", docH.SetIcon)
		// 项目页的条目固定：画布被固定到项目页顶部。
		docs.PATCH("/:id/pin", docH.SetPin)
		docs.POST("/:id/clone", docH.Clone)
		docs.DELETE("/:id", docH.Delete)
		docs.GET("/:id/ai-context", docH.AIContext)
		docs.POST("/:id/revisions", docH.CreateRevision)
		docs.GET("/:id/revisions", docH.ListRevisions)
		docs.GET("/:id/revisions/:rid/materialize", docH.Materialize)
		docs.GET("/:id/revisions/:rid/diff", docH.Diff)
		docs.POST("/:id/restore", docH.Restore)
		docs.GET("/:id/backrefs", knH.Backrefs)
	}

	// 素材库。身份只取登录态。静态路径必须写在 /:id 前面。
	library := h.Group("/media", middleware.AuthRequired(cfg.JWTSecret))
	{
		library.POST("/check", mediaH.Check)
		library.POST("/upload", mediaH.Upload)
		library.POST("/upload/chunk/prepare", mediaH.PrepareChunk)
		library.GET("/upload/chunk/:id", mediaH.ChunkStatus)
		library.POST("/upload/chunk/:id/part", mediaH.PutChunk)
		library.POST("/upload/chunk/:id/finish", mediaH.FinishChunk)
		library.GET("/preview/:id", mediaH.OfficePreview)
		library.GET("/categories", mediaH.ListCategories)
		library.POST("/categories", mediaH.CreateCategory)
		library.PUT("/categories/:id", mediaH.UpdateCategory)
		library.DELETE("/categories/:id", mediaH.DeleteCategory)
		library.GET("", mediaH.List)
		library.GET("/:id", mediaH.Get)
		library.DELETE("/:id", mediaH.Delete)
		library.POST("/:id/references", mediaH.AddReference)
		library.DELETE("/:id/references/:rid", mediaH.DeleteReference)
		library.POST("/:id/feishu/sync", mediaH.SyncFeishu)
	}

	// 通讯录（真人 @）。与其它已认证路由同组，必须带登录态。
	directory := h.Group("/directory", middleware.AuthRequired(cfg.JWTSecret))
	{
		directory.GET("/users", dirH.List)
	}

	// 项目：画布的容器。一个项目下有多张画布。
	projects := h.Group("/projects", middleware.AuthRequired(cfg.JWTSecret))
	{
		projects.GET("", projH.List)
		projects.POST("", projH.Create)
		// 静态段必须注册在 /:id 之前，否则会被当成 id 解析。
		projects.PUT("/reorder", projH.Reorder)
		projects.GET("/:id", projH.Get)
		projects.GET("/:id/refs", projH.Refs)
		// 项目页画布拖拽排序。静态段必须在 /:id 之前注册。
		projects.PUT("/:id/canvases/reorder", docH.ReorderCanvases)
		projects.PUT("/:id", projH.Rename)
		projects.DELETE("/:id", projH.Delete)
	}

	// 多维表格 Base Engine：Base/表/字段/记录/视图/公式 + SSE 事件流。
	// 多维表格域限流（共享方案 §10.9）：按用户 + 接口限速，超限返回 42901。
	baseLimiter := middleware.NewRateLimiter(float64(cfg.BaseRateLimitRPS), cfg.BaseRateLimitBurst)
	// 分享页是公开入口（靠 token 授权、无登录态），必须按 IP 限流：
	// RateLimit 的维度是「登录用户 × 接口类别」，没有 uid 会直接放行。
	shareLimiter := middleware.NewRateLimiter(float64(cfg.ShareRateLimitRPS), cfg.ShareRateLimitBurst)
	// 协同票据签发：按用户限流，挡住重连风暴（清单 034）。
	collabTicketLimiter := middleware.NewRateLimiter(float64(cfg.CollabTicketRateLimitRPS), cfg.CollabTicketRateLimitBurst)
	// 租户级动态配额：空间成员越多，配额越高（上限由配置控制），
	// 这样小空间不会因为多人同时操作而误伤，大空间也不会把服务打满。
	baseLimiter.SetQuotaResolver(func(tenantID string) middleware.Quota {
		if tenantID == "" {
			return middleware.Quota{}
		}
		var members int64
		if err := gdb.Table("kb_members").Where("project_id = ?", tenantID).Count(&members).Error; err != nil {
			// 查不到成员数就按默认配额走，不能因为统计失败就拒绝请求。
			return middleware.Quota{}
		}
		if members <= 1 {
			return middleware.Quota{}
		}
		scale := float64(members)
		if max := float64(cfg.BaseTenantScaleMax); max > 0 && scale > max {
			scale = max
		}
		return middleware.Quota{
			RPS:   float64(cfg.BaseRateLimitRPS) * scale,
			Burst: int(float64(cfg.BaseRateLimitBurst) * scale),
		}
	})
	// OpenAPI 文档（共享方案 §10.9）：接口元数据 + 前端类型生成的唯一来源。
	h.GET("/openapi.json", api.OpenAPIHandler)

	publicFormNoStore := middleware.NoStore()
	h.GET("/public/base-forms/:token", middleware.RateLimit(baseLimiter), publicFormNoStore, baseH.DescribePublicForm)
	h.GET("/public/knowledge/spaces/:spaceId", middleware.RateLimit(baseLimiter), publicFormNoStore, knH.PublicSpaceTree)
	h.GET("/public/knowledge/sites/:slug", middleware.RateLimit(baseLimiter), publicFormNoStore, knH.PublicSpaceBySlug)
	h.GET("/public/knowledge/sites/:slug/nodes/:nodeId", middleware.RateLimit(baseLimiter), publicFormNoStore, knH.PublicSpaceNodeDoc)
	h.GET("/public/knowledge/by-host", middleware.RateLimit(baseLimiter), publicFormNoStore, knH.PublicSpaceByHost)
	h.GET("/public/knowledge/by-host/nodes/:nodeId", middleware.RateLimit(baseLimiter), publicFormNoStore, knH.PublicHostNodeDoc)
	h.GET("/public/knowledge/spaces/:spaceId/nodes/:nodeId", middleware.RateLimit(baseLimiter), publicFormNoStore, knH.PublicSpaceNodeDoc)
	h.POST("/public/base-forms/:token", middleware.RateLimit(baseLimiter), publicFormNoStore, baseH.SubmitPublicForm)
	h.GET("/public/base/records/:token", middleware.RateLimit(baseLimiter), publicFormNoStore, baseH.PublicRecord)
	baseGroup := h.Group("/projects/:projectId/base", middleware.AuthRequired(cfg.JWTSecret), middleware.RateLimit(baseLimiter))
	{
		baseGroup.POST("/ensure", baseH.EnsureBase)
		baseGroup.GET("/bases", baseH.ListBases)
		baseGroup.POST("/bases", baseH.CreateBase)
		baseGroup.PATCH("/bases/:baseId", baseH.UpdateBase)
		baseGroup.DELETE("/bases/:baseId", baseH.DeleteBase)
		baseGroup.GET("/field-types", baseH.FieldTypes)
		// 兼容路径：/fields/types 与 /field-types 等价。
		baseGroup.GET("/fields/types", baseH.FieldTypes)
		// 可观测性：JSON 快照与 Prometheus 文本。
		baseGroup.GET("/metrics", baseH.Metrics)
		baseGroup.GET("/metrics/prometheus", baseH.MetricsPrometheus)
		// 只读 GET 接口（技术文档 §10）：Base / 记录 / 视图详情。
		baseGroup.GET("/bases/:baseId", baseH.GetBase)
		baseGroup.POST("/bases/:baseId/retry-migration", baseH.RetryMigration)
		baseGroup.POST("/views/:viewId/form-link", baseH.IssueFormLink)
		baseGroup.GET("/records/:recordId", baseH.GetRecord)
		baseGroup.GET("/views/:viewId", baseH.GetView)
		baseGroup.POST("/views/:viewId/query", baseH.QueryView)
		baseGroup.GET("/events", baseH.Events)
		baseGroup.GET("/:baseId/audit", baseH.ListAudit)
		baseGroup.GET("/doc-backrefs/:nodeId", baseH.ListDocBackrefs)
		baseGroup.GET("/embedders/:baseId", baseH.ListBaseEmbedders)
		baseGroup.GET("/:baseId/tables", baseH.ListTables)
		baseGroup.POST("/:baseId/tables", baseH.CreateTable)
		baseGroup.GET("/tables/:tableId", baseH.ListFields)
		baseGroup.PATCH("/tables/:tableId", baseH.UpdateTable)
		baseGroup.DELETE("/tables/:tableId", baseH.DeleteTable)
		baseGroup.GET("/tables/:tableId/fields", baseH.ListFields)
		baseGroup.GET("/tables/:tableId/schema", baseH.TableSchema)
		baseGroup.POST("/tables/:tableId/fields", baseH.CreateField)
		baseGroup.PATCH("/tables/:tableId/fields/order", baseH.ReorderFields)
		baseGroup.POST("/tables/:tableId/records", baseH.CreateRecord)
		baseGroup.POST("/tables/:tableId/query", baseH.QueryRecords)
		baseGroup.POST("/tables/:tableId/summary", baseH.SummaryRecords)
		baseGroup.POST("/tables/:tableId/records/transfer", baseH.TransferRecord)
		baseGroup.POST("/tables/:tableId/records/batch", baseH.BatchRecords)
		baseGroup.POST("/tables/:tableId/records/reorder", baseH.ReorderRecords)
		baseGroup.GET("/tables/:tableId/views", baseH.ListViews)
		baseGroup.POST("/tables/:tableId/views", baseH.CreateView)
		baseGroup.POST("/tables/:tableId/formulas/validate", baseH.ValidateFormula)
		baseGroup.POST("/tables/:tableId/formulas/preview", baseH.PreviewFormula)
		baseGroup.GET("/tables/:tableId/config-export", baseH.ExportTableConfig)
		baseGroup.POST("/tables/config-import", baseH.ImportTableConfig)
		baseGroup.POST("/tables/:tableId/config-merge", baseH.MergeTableConfig)
		baseGroup.PATCH("/fields/:fieldId", baseH.UpdateField)
		baseGroup.DELETE("/fields/:fieldId", baseH.DeleteField)
		baseGroup.POST("/fields/:fieldId/migrate", baseH.MigrateField)
		baseGroup.PUT("/fields/:fieldId/formula", baseH.SaveFormula)
		baseGroup.GET("/fields/:fieldId/formula", baseH.GetFieldFormula)
		baseGroup.GET("/fields/:fieldId/formula/dependencies", baseH.ListFormulaDependencies)
		baseGroup.GET("/records/:recordId/doc-references", baseH.ListRecordDocReferences)
		baseGroup.GET("/records/:recordId/grants", baseH.ListRecordGrants)
		baseGroup.GET("/records/:recordId/relations", baseH.ListRecordRelations)
		baseGroup.GET("/records/:recordId/comments", baseH.ListRecordComments)
		baseGroup.POST("/records/:recordId/comments", baseH.AddRecordComment)
		baseGroup.GET("/tables/:tableId/link-targets", baseH.ListLinkTargets)
		// 异步导入任务：提交即返回 jobId，进度可轮询、可取消。
		baseGroup.POST("/tables/:tableId/import-jobs", baseH.CreateImportJob)
		baseGroup.GET("/tables/:tableId/import-jobs", baseH.ListImportJobs)
		baseGroup.GET("/import-jobs/:jobId", baseH.GetImportJob)
		baseGroup.POST("/import-jobs/:jobId/cancel", baseH.CancelImportJob)
		// 通讯录分组：人员字段可以引用「一个组」而不是一个人。
		baseGroup.GET("/user-groups", baseH.ListUserGroups)
		baseGroup.POST("/user-groups", baseH.CreateUserGroup)
		baseGroup.PATCH("/user-groups/:groupId", baseH.UpdateUserGroup)
		baseGroup.DELETE("/user-groups/:groupId", baseH.DeleteUserGroup)
		// 事件死信治理：运维查看 / 人工重投。
		baseGroup.GET("/outbox/dead-letters", baseH.ListDeadLetters)
		baseGroup.POST("/outbox/dead-letters/:eventId/retry", baseH.RetryDeadLetter)
		// 引用 / 汇总字段（lookup / rollup）：读配置 + 手动触发重算。
		baseGroup.GET("/tables/:tableId/computed-fields", baseH.ListComputedFields)
		baseGroup.POST("/tables/:tableId/lookup-rollup/recalc", baseH.RecalcLookupRollup)
		baseGroup.POST("/tables/:tableId/revise", baseH.ReviseTable)
		baseGroup.POST("/tables/:tableId/automations", baseH.SaveAutomations)
		baseGroup.POST("/tables/:tableId/aggregate", baseH.AggregateTable)
		baseGroup.POST("/tables/:tableId/external-source", baseH.SaveExternalSource)
		baseGroup.POST("/tables/:tableId/external-source/pull", baseH.PullExternalSource)
		baseGroup.POST("/tables/:tableId/cell-presence", baseH.TouchCellPresence)
		baseGroup.GET("/tables/:tableId/cell-presence", baseH.ListCellPresence)
		baseGroup.POST("/records/:recordId/fill-summary", baseH.FillRecordSummary)
		baseGroup.GET("/records/:recordId/status-durations", baseH.StatusDurations)
		baseGroup.POST("/records/:recordId/share", baseH.IssueRecordShare)
		baseGroup.PATCH("/records/:recordId", baseH.UpdateRecord)
		baseGroup.DELETE("/records/:recordId", baseH.DeleteRecord)
		baseGroup.PATCH("/views/:viewId", baseH.UpdateView)
		baseGroup.DELETE("/views/:viewId", baseH.DeleteView)
	}

	// AI 构建模式：对话规划接口。
	aiBuild := h.Group("/ai-builder", middleware.AuthRequired(cfg.JWTSecret))
	{
		aiBuild.POST("/plan", aiBuildH.Plan)
		aiBuild.POST("/edit", aiBuildH.Edit)
	}
	// 富文本编辑器的 AI 写作（改写 / 续写 / 总结）：没配 AI 时前端回退本地规则。
	aiWrite := h.Group("/ai", middleware.AuthRequired(cfg.JWTSecret))
	{
		aiWrite.GET("/status", aiWriteH.Status)
		aiWrite.POST("/rewrite", aiWriteH.Rewrite)
	}
	// 知识库目录树：挂在项目下的文档/文件夹组织。
	knowledge := h.Group("/projects/:projectId/knowledge", middleware.AuthRequired(cfg.JWTSecret))
	{
		knowledge.GET("/tree", knH.Tree)
		// 条 12：大库树的服务端游标分页（?cursor=&limit=）与增量变更（/tree/changes）。
		knowledge.GET("/tree/changes", knH.TreeChanges)
		// 知识库（知识空间）：一个项目可以有多个，项目页与画布并列展示。
		knowledge.GET("/spaces", knH.ListSpaces)
		knowledge.POST("/spaces", knH.CreateSpace)
		// 静态段必须注册在 /spaces/:spaceId 之前，否则会被当成 spaceId。
		knowledge.POST("/spaces/reorder", knH.ReorderSpaces)
		knowledge.GET("/spaces/:spaceId/quota", knH.GetSpaceQuota)
		knowledge.GET("/reading-report", knH.ReadingReport)
		knowledge.GET("/permission-matrix", knH.PermissionMatrix)
		knowledge.GET("/permission-matrix/self-check", knH.SelfCheckPermissionMatrix)
		knowledge.GET("/media-policy", knH.GetMediaPolicy)
		knowledge.PUT("/media-policy", knH.PutMediaPolicy)
		knowledge.GET("/media-refs", knH.ListMediaReferenceView)
		knowledge.GET("/attachments/search", knH.SearchAttachments)
		knowledge.GET("/approvals", knH.ListUnifiedApprovals)
		knowledge.GET("/class-grants", knH.ListClassGrants)
		knowledge.PUT("/class-grants", knH.PutClassGrant)
		knowledge.POST("/spaces/:spaceId/backup", knH.BackupSpaceNow)
		knowledge.GET("/spaces/:spaceId/backups", knH.ListSpaceBackups)
		knowledge.GET("/spaces/:spaceId/backup-schedule", knH.GetBackupSchedule)
		knowledge.PUT("/spaces/:spaceId/backup-schedule", knH.PutBackupSchedule)
		knowledge.GET("/spaces/:spaceId/tree-prefs", knH.GetTreePrefs)
		knowledge.PUT("/spaces/:spaceId/tree-prefs", knH.PutTreePrefs)
		knowledge.GET("/import-jobs", knH.ListKbImportJobs)
		knowledge.POST("/import-jobs", knH.CreateKbImportJob)
		knowledge.POST("/import-jobs/:jobId/resume", knH.ResumeKbImportJob)
		knowledge.POST("/import-jobs/:jobId/cancel", knH.CancelKbImportJob)
		knowledge.PATCH("/import-jobs/:jobId", knH.UpdateKbImportJob)
		knowledge.PATCH("/spaces/:spaceId", knH.UpdateSpace)
		knowledge.DELETE("/spaces/:spaceId", knH.DeleteSpace)
		knowledge.POST("/spaces/:spaceId/archive", knH.ArchiveSpace)
		knowledge.POST("/spaces/:spaceId/copy", knH.CopySpace)
		knowledge.POST("/spaces/:spaceId/transfer", knH.MoveSpaceProject)
		knowledge.GET("/search/suggest", knH.SuggestSearch)
		knowledge.POST("/publish/due", knH.PromoteScheduled)
		knowledge.GET("/retention/due", knH.ListDueRetention)
		knowledge.POST("/nodes", knH.Create)
		knowledge.PATCH("/nodes/:nodeId", knH.Update)
		knowledge.PATCH("/nodes/:nodeId/meta", knH.UpdateMeta)
		knowledge.POST("/nodes/:nodeId/move", knH.Move)
		knowledge.POST("/nodes/:nodeId/space", knH.MoveToSpace)
		knowledge.GET("/nodes/:nodeId/neighbors", knH.Neighbors)
		knowledge.POST("/nodes/:nodeId/copy", knH.Copy)
		knowledge.POST("/reorder", knH.Reorder)
		knowledge.DELETE("/nodes/:nodeId", knH.Delete)
		knowledge.GET("/trash", knH.Trash)
		knowledge.DELETE("/nodes/:nodeId/purge", knH.Purge)
		knowledge.POST("/batch", knH.Batch)
		knowledge.GET("/summary", knH.Summary)
		knowledge.GET("/events", knH.Events)
		knowledge.GET("/export", knH.ExportTree)
		// 节点分享链接：思维导图与多维表格没有文档正文，分享挂在节点上。
		knowledge.GET("/nodes/:nodeId/shares", knH.ListNodeShares)
		knowledge.POST("/nodes/:nodeId/shares", knH.CreateNodeShare)
		knowledge.DELETE("/nodes/:nodeId/shares/:shareId", knH.RevokeNodeShare)
		knowledge.PATCH("/nodes/:nodeId/shares/:shareId/allowlist", knH.SetShareAllowList)
		knowledge.PATCH("/nodes/:nodeId/shares/:shareId/embed-origins", knH.UpdateShareEmbedOrigins)
		knowledge.PATCH("/nodes/:nodeId/shares/:shareId/password", knH.UpdateSharePassword)
		knowledge.GET("/templates", knH.Templates)
		knowledge.POST("/templates", knH.CreateTemplate)
		knowledge.DELETE("/templates/:templateId", knH.DeleteTemplate)
		// 知识库 3.0：图谱、作者维度检索、节点数据、导入与飞书同步。
		knowledge.GET("/graph", knH.Graph)
		knowledge.GET("/search", knH.SearchSpace)
		knowledge.GET("/search/facets", knH.SearchFacets)
		knowledge.GET("/tags", knH.ListTags)
		knowledge.GET("/tags/:tag/documents", knH.AggregateByTag)
		knowledge.GET("/search/history", knH.ListSearchHistory)
		knowledge.POST("/search/history", knH.RememberSearch)
		knowledge.DELETE("/search/history", knH.ForgetSearch)
		knowledge.GET("/commented", knH.ListCommented)
		knowledge.GET("/unread", knH.ListUnread)
		knowledge.GET("/docs/:docId/evidence", knH.Evidence)
		knowledge.GET("/docs/:docId/related", knH.DocRelatedDocs)
		knowledge.POST("/docs/:docId/transfer", knH.TransferDocument)
		knowledge.POST("/docs/:docId/summary", knH.RecordEditSummary)
		knowledge.GET("/docs/:docId/versions/compare", knH.CompareVersions)
		knowledge.POST("/docs/:docId/versions/:versionId/pin", knH.PinVersion)
		knowledge.GET("/docs/:docId/presence", knH.ListDocPresence)
		knowledge.GET("/docs/:docId/required-sections", knH.MissingTemplateSections)
		knowledge.GET("/docs/:docId/versions/:versionId/section", knH.VersionSection)
		knowledge.POST("/docs/:docId/versions/:versionId/section", knH.ApplyVersionSection)
		knowledge.POST("/docs/:docId/versions/:versionId/restore", knH.RestoreVersion)
		knowledge.GET("/assets/:assetId/usages", knH.ListAssetUsages)
		knowledge.POST("/assets/:assetId/retarget", knH.RetargetAsset)
		knowledge.GET("/spaces/:spaceId/audit", knH.AuditSpace)
		knowledge.POST("/ask", knH.Ask)
		knowledge.GET("/nodes/:nodeId/data", knH.GetNodeData)
		knowledge.GET("/nodes/:nodeId/data/scoped", knH.GetNodeDataScoped)
		knowledge.PUT("/nodes/:nodeId/data/row-visibility", knH.SetSheetRowVisibility)
		knowledge.PUT("/nodes/:nodeId/data", knH.SaveNodeData)
		knowledge.POST("/import", knH.ImportFile)
		knowledge.POST("/import/notion-zip", knH.ImportNotionZip)
		knowledge.POST("/export/subtree", knH.ExportSubtree)
		knowledge.GET("/tree/children", knH.TreeChildren)
		knowledge.POST("/pinyin/backfill", knH.BackfillPinyin)
		knowledge.POST("/dangling-refs/repair", knH.RepairDanglingRefs)
		knowledge.GET("/attachments/pack", knH.PackAttachments)
		knowledge.GET("/orphans/preview", knH.PreviewOrphans)
		knowledge.POST("/orphans/purge", knH.PurgeOrphans)
		knowledge.GET("/shares/expired", knH.ListExpiredShares)
		knowledge.POST("/shares/expired/purge", knH.PurgeExpiredShares)
		knowledge.GET("/nodes/:nodeId/attachment-data", knH.GetAttachmentHistory)
		knowledge.POST("/nodes/:nodeId/replace-attachment", knH.ReplaceAttachment)
		knowledge.POST("/nodes/:nodeId/restore-attachment", knH.RestoreAttachment)
		knowledge.GET("/media-orphans/preview", knH.PreviewMediaOrphans)
		knowledge.POST("/media-orphans/purge", knH.PurgeMediaOrphans)
		knowledge.GET("/attachment-downloads", knH.ListAttachmentDownloads)
		knowledge.POST("/attachment-downloads", knH.RecordAttachmentDownload)
		knowledge.GET("/permission-events", knH.ListPermissionEvents)
		knowledge.GET("/watches", knH.ListDocWatches)
		knowledge.POST("/docs/:docId/watch", knH.WatchDocument)
		knowledge.DELETE("/docs/:docId/watch", knH.UnwatchDocument)
		knowledge.GET("/my-role", knH.MySpaceRole)
		knowledge.POST("/shortcuts", knH.CreateShortcut)
		knowledge.GET("/spaces/:spaceId/groups", knH.ListSpaceGroups)
		knowledge.POST("/spaces/:spaceId/groups", knH.CreateSpaceGroup)
		knowledge.GET("/spaces/:spaceId/delete-preview", knH.PreviewDeleteSpace)
		knowledge.DELETE("/spaces/:spaceId/groups/:groupId", knH.DeleteSpaceGroup)
		knowledge.POST("/spaces/:spaceId/groups/:groupId/members", knH.AddSpaceGroupMember)
		knowledge.DELETE("/spaces/:spaceId/groups/:groupId/members/:userId", knH.RemoveSpaceGroupMember)
		knowledge.POST("/feishu/import", knH.ImportFeishuSpace)
		knowledge.POST("/feishu/import-doc", knH.ImportFeishuDoc)
		knowledge.POST("/feishu/import-docs", knH.ImportFeishuDocs)
		knowledge.POST("/feishu/notify", knH.NotifyFeishu)
		// 知识库 4.0：归档区、节点统计、关联推荐、模板维护、跨类型检索、
		// 空间打包导出、敏感扫描、质量体检与回收站清理。
		knowledge.GET("/archived", knH.Archived)
		knowledge.GET("/nodes/:nodeId/stats", knH.NodeStats)
		knowledge.GET("/nodes/:nodeId/related", knH.RelatedDocs)
		knowledge.POST("/summaries/fill", knH.FillSummaries)
		knowledge.PATCH("/templates/:templateId", knH.UpdateTemplate)
		knowledge.POST("/ask/followup", knH.AskFollowUp)
		knowledge.GET("/export/zip", knH.ExportZip)
		knowledge.GET("/export/static-site", knH.ExportStaticSite)
		knowledge.GET("/similar", knH.SimilarDocs)
		knowledge.GET("/quality", knH.QualityAudit)
		knowledge.POST("/scan", knH.ScanSensitive)
		knowledge.POST("/trash/purge", knH.PurgeTrash)
		// 知识库 5.0：模板属性与模板建文档、属性看板与批量改属性、节点权限、
		// 分享白名单、标签词库、导入预览与批量导入。
		knowledge.POST("/templates/:templateId/docs", knH.CreateDocFromTemplate)
		knowledge.GET("/members", knH.ListMembers)
		knowledge.POST("/members", knH.SetMemberRole)
		knowledge.DELETE("/members/:userId", knH.RemoveMember)
		knowledge.POST("/templates/:templateId/publish", knH.PublishTemplate)
		knowledge.GET("/semantic", knH.SemanticSearch)
		knowledge.POST("/index", knH.IndexDocument)
		knowledge.POST("/meeting/minutes", knH.BuildMeetingMinutes)
		knowledge.POST("/audio/transcribe", knH.TranscribeAudio)
		knowledge.POST("/transcript", knH.CreateDocFromTranscript)
		knowledge.PATCH("/templates/:templateId/properties", knH.UpdateTemplateProperties)
		knowledge.GET("/props/board", knH.DocPropsBoard)
		knowledge.POST("/props/batch", knH.BatchDocProps)
		knowledge.PATCH("/nodes/:nodeId/access", knH.SetNodeAccess)
		knowledge.GET("/tags/dict", knH.ListTagDict)
		knowledge.POST("/tags/dict", knH.AddTagDict)
		knowledge.DELETE("/tags/dict/:dictId", knH.DeleteTagDict)
		knowledge.POST("/import/preview", knH.PreviewImport)
		knowledge.POST("/import/batch", knH.ImportFiles)
		knowledge.POST("/import/attachment", knH.ImportAttachment)
		knowledge.POST("/import/media", knH.ImportMediaNode)
		knowledge.GET("/workspace-state", knH.GetWorkspaceState)
		knowledge.PUT("/workspace-state", knH.PutWorkspaceState)
		knowledge.GET("/comments/open", knH.ListOpenComments)
		knowledge.GET("/comments/assigned", knH.ListAssignedComments)
		knowledge.PUT("/comments/:commentId/task", knH.PutCommentTask)
		knowledge.GET("/reading/later", knH.ListReadLater)
		knowledge.GET("/reading/:docId", knH.GetReading)
		knowledge.PUT("/reading/:docId", knH.PutReading)
		knowledge.GET("/highlights/:docId", knH.ListHighlights)
		knowledge.POST("/highlights", knH.AddHighlight)
		knowledge.GET("/docs/:docId/policy", knH.GetDocPolicy)
		knowledge.PUT("/docs/:docId/policy", knH.PutDocPolicy)
		knowledge.POST("/docs/:docId/review", knH.ActReview)
		knowledge.POST("/docs/:docId/suggestions/decide", knH.DecideDocSuggestions)
		knowledge.GET("/docs/:docId/editable", knH.CheckDocEdit)
		knowledge.POST("/titles/redirect", knH.RememberTitle)
		knowledge.GET("/titles/resolve", knH.ResolveTitle)
		knowledge.POST("/access-requests", knH.RequestAccess)
		knowledge.GET("/access-requests", knH.ListAccessRequests)
		knowledge.POST("/access-requests/:requestId/decision", knH.DecideAccess)
		knowledge.GET("/notify-pref", knH.GetNotifyPref)
		knowledge.PUT("/notify-pref", knH.PutNotifyPref)
		knowledge.GET("/catalog-views", knH.ListCatalogViews)
		knowledge.PUT("/catalog-views", knH.SaveCatalogView)
		knowledge.POST("/nodes/:nodeId/transfer", knH.MoveSubtree)
		knowledge.GET("/docs/:docId/blocks/:blockId/zoom", knH.BlockZoom)
		knowledge.GET("/docs/:docId/blocks/:blockId/backlinks", knH.InboundBlockRefs)
		knowledge.POST("/docs/:docId/block-refs", knH.AddBlockRef)
		knowledge.PUT("/docs/:docId/blocks/:blockId/attrs", knH.SetBlockAttrs)
		knowledge.GET("/docs/:docId/unlinked", knH.UnlinkedMentions)
		knowledge.GET("/docs/:docId/surface", knH.GetDocSurface)
		knowledge.PUT("/docs/:docId/surface", knH.SaveDocSurface)
		knowledge.POST("/query", knH.QueryNodes)
		knowledge.GET("/block-attrs", knH.QueryBlockAttrs)
		knowledge.POST("/daily-note", knH.EnsureDailyNote)
		knowledge.POST("/clip", knH.ClipURL)
		knowledge.PUT("/hoist", knH.SetHoistRoot)
		knowledge.POST("/nodes/:nodeId/clone", knH.CloneNode)
		knowledge.POST("/flashcards", knH.CreateFlashcard)
		knowledge.GET("/flashcards/due", knH.DueFlashcards)
		knowledge.POST("/flashcards/:cardId/review", knH.ReviewFlashcard)
		knowledge.POST("/nodes/:nodeId/pdf-annotations", knH.AddPDFAnnotation)
		knowledge.GET("/nodes/:nodeId/pdf-annotations", knH.ListPDFAnnotations)
		knowledge.GET("/nodes/:nodeId/outline", knH.MindmapOutline)
		knowledge.PUT("/nodes/:nodeId/outline", knH.MindmapOutline)
		knowledge.GET("/nodes/:nodeId/opml", knH.ExportMindmapOPML)
		knowledge.POST("/nodes/:nodeId/presence", knH.TouchNodePresence)
	}

	// 知识库文档级能力：属性、评论、最近浏览、导出。
	knowledgeDocs := h.Group("/documents", middleware.AuthRequired(cfg.JWTSecret))
	{
		knowledgeDocs.GET("/:id/properties", knH.GetDocProps)
		knowledgeDocs.PUT("/:id/properties", knH.UpdateDocProps)
		knowledgeDocs.GET("/:id/comments", knH.ListComments)
		knowledgeDocs.POST("/:id/comments", knH.AddComment)
		knowledgeDocs.PATCH("/:id/comments/:commentId", knH.UpdateComment)
		knowledgeDocs.DELETE("/:id/comments/:commentId", knH.DeleteComment)
		knowledgeDocs.POST("/:id/comments/:commentId/reanchor", knH.ReanchorComment)
		knowledgeDocs.POST("/:id/view", knH.TouchView)
		knowledgeDocs.GET("/:id/knowledge-export", knH.ExportDoc)
		knowledgeDocs.GET("/knowledge/recent", knH.RecentViews)
		// 分享链接、历史版本对比、在线协作状态、摘要与标签。
		knowledgeDocs.GET("/:id/shares", knH.ListShares)
		knowledgeDocs.POST("/:id/shares", knH.CreateShare)
		knowledgeDocs.DELETE("/:id/shares/:shareId", knH.RevokeShare)
		knowledgeDocs.PATCH("/:id/shares/:shareId/exports", knH.UpdateShareExportPolicy)
		knowledgeDocs.PATCH("/:id/shares/:shareId/password", knH.UpdateSharePassword)
		knowledgeDocs.GET("/:id/versions", knH.ListVersions)
		knowledgeDocs.GET("/:id/versions/:from/diff/:to", knH.VersionDiff)
		knowledgeDocs.POST("/:id/presence", knH.PresenceHeartbeat)
		knowledgeDocs.GET("/:id/presence", knH.PresenceList)
		knowledgeDocs.GET("/:id/summary", knH.DocSummary)
		knowledgeDocs.GET("/:id/tags", knH.DocTags)
		knowledgeDocs.POST("/:id/versions/:versionId/label", knH.LabelVersion)
		knowledgeDocs.GET("/:id/versions/authors", knH.VersionAuthors)
		knowledgeDocs.POST("/:id/save-as-template", knH.SaveDocAsTemplate)
		knowledgeDocs.GET("/:id/structure", knH.DocStructure)
		knowledgeDocs.POST("/:id/suggest", knH.SuggestWriting)
		knowledgeDocs.POST("/:id/suggest/stream", knH.SuggestWritingStream)
		knowledgeDocs.GET("/:id/crdt", knH.CRDTUpdates)
		knowledgeDocs.POST("/:id/crdt", knH.AppendCRDT)
		// 正文协同操作日志：HTTP 仍走 Bearer 鉴权。WebSocket 在组外单独挂载。
		knowledgeDocs.GET("/:id/operations", collabH.ListOperations)
		knowledgeDocs.POST("/:id/operations", collabH.AppendOperation)
		knowledgeDocs.GET("/:id/audit", auditH.ListAudit)
		knowledgeDocs.GET("/:id/blocks", blockH.ListBlocks)
		knowledgeDocs.GET("/:id/blocks/:blockId/refs", blockH.ListBlockRefs)
		knowledgeDocs.GET("/:id/blocks/:blockId/guard", blockH.CheckDeletable)
		knowledgeDocs.GET("/:id/blocks/:blockId", blockH.GetBlock)
		knowledgeDocs.PATCH("/:id/blocks/:blockId/permission", blockH.UpdatePermission)
		// 知识库 5.0：自定义字段、评论增强、任务块、大纲与目录、docx 导出。
		knowledgeDocs.PUT("/:id/properties/fields", knH.UpdateDocFields)
		knowledgeDocs.POST("/:id/comments/:commentId/reaction", knH.ToggleCommentReaction)
		knowledgeDocs.POST("/:id/comments/read", knH.MarkCommentsRead)
		knowledgeDocs.GET("/:id/versions/:versionId/comments", knH.VersionComments)
		knowledgeDocs.GET("/:id/tasks", knH.DocTasks)
		knowledgeDocs.PATCH("/:id/tasks/:index", knH.ToggleDocTask)
		knowledgeDocs.GET("/:id/outline", knH.DocOutline)
		knowledgeDocs.POST("/:id/outline/reorder", knH.ReorderOutline)
		knowledgeDocs.PATCH("/:id/shares/:shareId/allowlist", knH.SetShareAllowList)
		knowledgeDocs.PATCH("/:id/shares/:shareId/embed-origins", knH.UpdateShareEmbedOrigins)
		knowledgeDocs.GET("/:id/docx", knH.ExportDocx)
	}

	// 正文协同 WebSocket：先用 Bearer 换一次性票据（?ticket=），旧的 ?token= 仍兼容。
	h.GET("/documents/:id/collab", collabH.ServeWS)
	h.POST("/documents/:id/collab-ticket", middleware.AuthRequired(cfg.JWTSecret), middleware.RateLimit(collabTicketLimiter), collabH.CollabTicket)

	// 跨项目检索与问答：本人全部项目的语料。
	h.GET("/knowledge/search/global", middleware.AuthRequired(cfg.JWTSecret), knH.GlobalSearch)
	h.POST("/knowledge/ask/global", middleware.AuthRequired(cfg.JWTSecret), knH.AskGlobal)

	// 分享页是公开入口：靠分享 token 授权，不需要登录态。
	// 按 IP 限流。RateLimit 没有登录用户会直接放行，公开路由必须走这一条。
	shareLimit := middleware.RateLimitByIP(shareLimiter)
	// 分享正文凭 URL 里的 token 授权：不允许被浏览器或中间代理缓存，
	// 否则撤销分享撤不干净（缓存副本仍然可读）。
	shareNoStore := middleware.NoStore()
	h.GET("/knowledge/shares/:token", shareLimit, shareNoStore, knH.SharedDoc)
	h.GET("/knowledge/shares/:token/frame", shareLimit, shareNoStore, knH.ShareFrame)
	h.GET("/knowledge/shares/:token/embed-check", shareLimit, shareNoStore, knH.ShareEmbedCheck)
	// 口令走请求体，不进 URL（浏览器历史 / Referer / 代理日志都不会留下明文）。
	h.POST("/knowledge/shares/:token/unlock", shareLimit, shareNoStore, knH.ShareUnlock)
	h.POST("/knowledge/shares/:token/export-attempt", shareLimit, shareNoStore, knH.ShareExportAttempt)
	h.GET("/knowledge/references/check", middleware.AuthRequired(cfg.JWTSecret), knH.CheckReferencePermissions)
	// 链接卡片预览：抓取在服务端完成并走 netguard（拒绝内网 / 元数据地址），
	// 前端不再直接访问用户填的第三方地址。
	h.POST("/knowledge/link-preview", middleware.AuthRequired(cfg.JWTSecret), knH.LinkPreview)
	h.POST("/knowledge/shares/:token/comments", shareLimit, shareNoStore, knH.AddShareComment)
	h.PUT("/knowledge/shares/:token/content", shareLimit, shareNoStore, knH.UpdateShareContent)
	h.PUT("/knowledge/shares/:token/node-data", shareLimit, shareNoStore, knH.UpdateShareNodeData)

	// 活动日志查询（当前账号自己的记录）。
	h.GET("/logs", middleware.AuthRequired(cfg.JWTSecret), logsH.List)
	h.POST("/client-errors", middleware.AuthRequired(cfg.JWTSecret), handler.NewClientErrorHandler().Report)
	h.GET("/notifications", middleware.AuthRequired(cfg.JWTSecret), knH.ListNotifications)
	h.POST("/notifications/:id/read", middleware.AuthRequired(cfg.JWTSecret), knH.MarkNotificationRead)

	log.Printf("MetaMatrix API (Hertz+GORM) listening on http://localhost:%d", cfg.Port)
	h.Spin()
}
