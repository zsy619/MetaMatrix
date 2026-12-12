/** 表单分支与洞察视图的纯计算，前后端语义一致。 */

export type FormBranch = {
  whenField: string
  equals: string
  show: string[]
}

/** 被任一分支点名的字段，只有条件命中才显示；其余字段始终显示。 */
export function visibleFormFields(
  all: string[],
  answers: Record<string, string>,
  branches: FormBranch[],
): string[] {
  const controlled = new Set<string>()
  const shown = new Set<string>()
  for (const branch of branches) {
    const hit = String(answers[branch.whenField] ?? '') === branch.equals
    for (const id of branch.show) {
      controlled.add(id)
      if (hit) shown.add(id)
    }
  }
  return all.filter((id) => !controlled.has(id) || shown.has(id))
}

export function laneKey(value: unknown): string {
  if (value === undefined || value === null || value === '') return '未分组'
  return String(value)
}
