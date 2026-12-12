package service

// 条 56：纯知识表 / 嵌入多维表「行可见范围」与知识库分享角色交叉的拒绝语义对照。
//
// 口径（与 GetSharedDoc / liveBaseSheet / scopePureSheetNodeData / SetSheetRowVisibility 一致）：
//   - 空间编辑者及以上：可见 restricted 行，可设置行可见范围；
//   - 空间浏览者：不可见 restricted，不可设置；
//   - 外部分享（含 share view / share edit / 匿名嵌入）：一律按公开访客过滤，只见 space 行；
//     分享 edit 也不开放「设行可见范围」或写回 restricted（ShareView 表格只读）。

type SheetRowActor string

const (
	SheetRowActorSpaceAdmin  SheetRowActor = "space_admin"
	SheetRowActorSpaceEditor SheetRowActor = "space_editor"
	SheetRowActorSpaceViewer  SheetRowActor = "space_viewer"
	SheetRowActorShareViewer  SheetRowActor = "share_viewer"
	SheetRowActorShareEditor  SheetRowActor = "share_editor"
	SheetRowActorShareAnon    SheetRowActor = "share_anonymous"
)

type SheetRowAction string

const (
	SheetRowActionSeeRestricted  SheetRowAction = "see_restricted_rows"
	SheetRowActionSetVisibility  SheetRowAction = "set_row_visibility"
	SheetRowActionMutateViaShare SheetRowAction = "mutate_rows_via_share"
)

// SheetRowActorForShareRole 把分享链接角色映射到行可见范围主体。
func SheetRowActorForShareRole(role string) SheetRowActor {
	switch role {
	case "edit":
		return SheetRowActorShareEditor
	case "comment", "view", "viewer", "":
		return SheetRowActorShareViewer
	default:
		return SheetRowActorShareViewer
	}
}

// SheetRowAccessAllowed 返回主体×动作是否允许，以及说明。
func SheetRowAccessAllowed(actor SheetRowActor, action SheetRowAction) (allowed bool, note string) {
	switch action {
	case SheetRowActionSeeRestricted:
		switch actor {
		case SheetRowActorSpaceAdmin, SheetRowActorSpaceEditor:
			return true, "空间编辑者及以上可见全部行（含 restricted）"
		case SheetRowActorSpaceViewer:
			return false, "空间浏览者看不到 restricted 行"
		case SheetRowActorShareEditor:
			return false, "分享可编辑角色仍按公开访客过滤，不见 restricted"
		case SheetRowActorShareViewer, SheetRowActorShareAnon:
			return false, "分享/嵌入访客只见 space 行"
		}
	case SheetRowActionSetVisibility:
		switch actor {
		case SheetRowActorSpaceAdmin, SheetRowActorSpaceEditor:
			return true, "仅空间编辑者及以上可改行可见范围"
		default:
			return false, "浏览者与外部分享角色不可改行可见范围"
		}
	case SheetRowActionMutateViaShare:
		return false, "分享页表格只读；即使 share edit 也不经分享链路改行或可见范围"
	}
	return false, "未知主体或动作"
}

// SheetRowShareCrossMatrix 条 56 对照表（供权限矩阵 API / 测试共用）。
func SheetRowShareCrossMatrix() []PermMatrixRow {
	actors := []SheetRowActor{
		SheetRowActorSpaceAdmin,
		SheetRowActorSpaceEditor,
		SheetRowActorSpaceViewer,
		SheetRowActorShareViewer,
		SheetRowActorShareEditor,
		SheetRowActorShareAnon,
	}
	actions := []SheetRowAction{
		SheetRowActionSeeRestricted,
		SheetRowActionSetVisibility,
		SheetRowActionMutateViaShare,
	}
	out := make([]PermMatrixRow, 0, len(actors)*len(actions))
	for _, actor := range actors {
		scope := "internal"
		if actor == SheetRowActorShareViewer || actor == SheetRowActorShareEditor || actor == SheetRowActorShareAnon {
			scope = "share"
		}
		for _, action := range actions {
			ok, note := SheetRowAccessAllowed(actor, action)
			out = append(out, PermMatrixRow{
				Role:    string(actor),
				Action:  string(action),
				Allowed: ok,
				Scope:   scope,
				Note:    note,
			})
		}
	}
	return out
}
