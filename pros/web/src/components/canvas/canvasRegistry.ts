/**
 * 画布模板注册表。
 *
 * 画布有 80 多个模板，每个模板的文档结构都不一样（`current_data.type` 区分）。
 * 原来派发逻辑写在 `CanvasViewport.vue` 里，是 80 多层 `v-if / v-else-if`：
 * 加模板要同时改模板和组件、判定逻辑没法单测、也统计不清有哪些模板。
 *
 * 这里把「类型判定 → 模板组件」收成一张表：
 * - 顺序 = 注册顺序，仍然是「第一个命中的生效」（human-ai 优先于 dual）；
 * - 判定函数、模板组件、文档结构都不动，**存量画布零影响**；
 * - 想知道「支持哪些模板」「某个模板属于哪一类」直接读这张表。
 */
import { defineAsyncComponent, type Component } from 'vue'
import {
  isAarrDoc,
  isAbcModelDoc,
  isAiBoundaryDoc,
  isAiTradeoffDoc,
  isAnnualSummaryDoc,
  isAnsoffDoc,
  isBcgDoc,
  isBreakEvenDoc,
  isBusinessFormulaDoc,
  isBusinessFormulaPatternsDoc,
  isBusinessModelCanvasDoc,
  isCashFlowDoc,
  isContextSixElementsDoc,
  isConversionTradeoffDoc,
  isCultivationMountainDoc,
  isDailyKanbanDoc,
  isDeepReviewDoc,
  isDeliberatePracticeDoc,
  isDemandTriangleDoc,
  isDualTriangleDoc,
  isEmpathyDoc,
  isErrcDoc,
  isFdeSheetDoc,
  isFiveForcesDoc,
  isFiveStepAdvancedDoc,
  isFiveStepBasicDoc,
  isFiveStepChallengeDoc,
  isFiveStepDivisionDoc,
  isFiveStepDoc,
  isFiveStepProDoc,
  isGoldenCircleDoc,
  isGrowthAssumptionsDoc,
  isHackerFiveStepsDoc,
  isImpactEffortDoc,
  isIncidentReviewDoc,
  isIncomeStatementDoc,
  isIndustryAnalysisDoc,
  isIndustryForecastDoc,
  isIpoDoc,
  isJourneyDoc,
  isKanoDoc,
  isKeyResistanceDoc,
  isLeadershipTriangleDoc,
  isLeanCanvasDoc,
  isManjuTeardown5dDoc,
  isMarketingMixDoc,
  isMoscowDoc,
  isOkrDoc,
  isOnlineOfflineCommDoc,
  isOscarDoc,
  isPdcaDoc,
  isPeriodSummaryDoc,
  isPestleDoc,
  isPlayingToWinDoc,
  isPmCompetencyDoc,
  isPmRetroValueDoc,
  isPmSensitivity6dDoc,
  isPmSolutionTriangleDoc,
  isProductContentDoc,
  isProductFeatures5dDoc,
  isProjectGanttDoc,
  isQuadrantDoc,
  isRaciMatrixDoc,
  isRiceDoc,
  isRoiDecisionDoc,
  isRoiTradeoffDoc,
  isSceneThreeHighDoc,
  isScientificMeeting10pDoc,
  isScientificMeetingDoc,
  isScorecardDoc,
  isSevenSDoc,
  isSoarDoc,
  isStakeholderDoc,
  isSwotDoc,
  isTenCheckDoc,
  isThreeRingBasicsDoc,
  isTimeMatrixDoc,
  isUnitModelQuadrantDoc,
  isValueChainDoc,
  isValuePropositionDoc,
  isVrioDoc,
  isWorkStateZonesDoc,
  isYModelDoc
} from '../../types/canvas'

const AarrCanvas = defineAsyncComponent(() => import('./AarrCanvas.vue'))
const AbcModelCanvas = defineAsyncComponent(() => import('./AbcModelCanvas.vue'))
const AiBoundaryCanvas = defineAsyncComponent(() => import('./AiBoundaryCanvas.vue'))
const AiTradeoffCanvas = defineAsyncComponent(() => import('./AiTradeoffCanvas.vue'))
const AnnualSummaryCanvas = defineAsyncComponent(() => import('./AnnualSummaryCanvas.vue'))
const AnsoffCanvas = defineAsyncComponent(() => import('./AnsoffCanvas.vue'))
const BcgCanvas = defineAsyncComponent(() => import('./BcgCanvas.vue'))
const BreakEvenCanvas = defineAsyncComponent(() => import('./BreakEvenCanvas.vue'))
const BusinessFormulaCanvas = defineAsyncComponent(() => import('./BusinessFormulaCanvas.vue'))
const BusinessFormulaPatternsCanvas = defineAsyncComponent(() => import('./BusinessFormulaPatternsCanvas.vue'))
const BusinessModelCanvas = defineAsyncComponent(() => import('./BusinessModelCanvas.vue'))
const CashFlowCanvas = defineAsyncComponent(() => import('./CashFlowCanvas.vue'))
const ContextSixElementsCanvas = defineAsyncComponent(() => import('./ContextSixElementsCanvas.vue'))
const ConversionTradeoffCanvas = defineAsyncComponent(() => import('./ConversionTradeoffCanvas.vue'))
const CultivationMountainCanvas = defineAsyncComponent(() => import('./CultivationMountainCanvas.vue'))
const DailyKanbanCanvas = defineAsyncComponent(() => import('./DailyKanbanCanvas.vue'))
const DeepReviewCanvas = defineAsyncComponent(() => import('./DeepReviewCanvas.vue'))
const DeliberatePracticeCanvas = defineAsyncComponent(() => import('./DeliberatePracticeCanvas.vue'))
const DemandTriangleCanvas = defineAsyncComponent(() => import('./DemandTriangleCanvas.vue'))
const DualTriangleCanvas = defineAsyncComponent(() => import('./DualTriangleCanvas.vue'))
const DualTriangleHumanAiCanvas = defineAsyncComponent(() => import('./DualTriangleHumanAiCanvas.vue'))
const EmpathyCanvas = defineAsyncComponent(() => import('./EmpathyCanvas.vue'))
const ErrcCanvas = defineAsyncComponent(() => import('./ErrcCanvas.vue'))
const FdeSheetCanvas = defineAsyncComponent(() => import('./FdeSheetCanvas.vue'))
const FiveForcesCanvas = defineAsyncComponent(() => import('./FiveForcesCanvas.vue'))
const FiveStepAdvancedCanvas = defineAsyncComponent(() => import('./FiveStepAdvancedCanvas.vue'))
const FiveStepBasicCanvas = defineAsyncComponent(() => import('./FiveStepBasicCanvas.vue'))
const FiveStepCanvas = defineAsyncComponent(() => import('./FiveStepCanvas.vue'))
const FiveStepChallengeCanvas = defineAsyncComponent(() => import('./FiveStepChallengeCanvas.vue'))
const FiveStepDivisionCanvas = defineAsyncComponent(() => import('./FiveStepDivisionCanvas.vue'))
const FiveStepProCanvas = defineAsyncComponent(() => import('./FiveStepProCanvas.vue'))
const GoldenCircleCanvas = defineAsyncComponent(() => import('./GoldenCircleCanvas.vue'))
const GrowthAssumptionsCanvas = defineAsyncComponent(() => import('./GrowthAssumptionsCanvas.vue'))
const HackerFiveStepsCanvas = defineAsyncComponent(() => import('./HackerFiveStepsCanvas.vue'))
const ImpactEffortCanvas = defineAsyncComponent(() => import('./ImpactEffortCanvas.vue'))
const IncidentReviewCanvas = defineAsyncComponent(() => import('./IncidentReviewCanvas.vue'))
const IncomeStatementCanvas = defineAsyncComponent(() => import('./IncomeStatementCanvas.vue'))
const IndustryAnalysisCanvas = defineAsyncComponent(() => import('./IndustryAnalysisCanvas.vue'))
const IndustryForecastCanvas = defineAsyncComponent(() => import('./IndustryForecastCanvas.vue'))
const IpoCanvas = defineAsyncComponent(() => import('./IpoCanvas.vue'))
const JourneyCanvas = defineAsyncComponent(() => import('./JourneyCanvas.vue'))
const KanoCanvas = defineAsyncComponent(() => import('./KanoCanvas.vue'))
const KeyResistanceCanvas = defineAsyncComponent(() => import('./KeyResistanceCanvas.vue'))
const LeadershipTriangleCanvas = defineAsyncComponent(() => import('./LeadershipTriangleCanvas.vue'))
const LeanCanvas = defineAsyncComponent(() => import('./LeanCanvas.vue'))
const ManjuTeardown5dCanvas = defineAsyncComponent(() => import('./ManjuTeardown5dCanvas.vue'))
const MarketingMixCanvas = defineAsyncComponent(() => import('./MarketingMixCanvas.vue'))
const MoscowCanvas = defineAsyncComponent(() => import('./MoscowCanvas.vue'))
const OkrCanvas = defineAsyncComponent(() => import('./OkrCanvas.vue'))
const OnlineOfflineCommCanvas = defineAsyncComponent(() => import('./OnlineOfflineCommCanvas.vue'))
const OscarCanvas = defineAsyncComponent(() => import('./OscarCanvas.vue'))
const PdcaCanvas = defineAsyncComponent(() => import('./PdcaCanvas.vue'))
const PeriodSummaryCanvas = defineAsyncComponent(() => import('./PeriodSummaryCanvas.vue'))
const PestleCanvas = defineAsyncComponent(() => import('./PestleCanvas.vue'))
const PlayingToWinCanvas = defineAsyncComponent(() => import('./PlayingToWinCanvas.vue'))
const PmCompetencyCanvas = defineAsyncComponent(() => import('./PmCompetencyCanvas.vue'))
const PmRetroValueCanvas = defineAsyncComponent(() => import('./PmRetroValueCanvas.vue'))
const PmSensitivity6dCanvas = defineAsyncComponent(() => import('./PmSensitivity6dCanvas.vue'))
const PmSolutionTriangleCanvas = defineAsyncComponent(() => import('./PmSolutionTriangleCanvas.vue'))
const ProductContentCanvas = defineAsyncComponent(() => import('./ProductContentCanvas.vue'))
const ProductFeatures5dCanvas = defineAsyncComponent(() => import('./ProductFeatures5dCanvas.vue'))
const ProjectGanttCanvas = defineAsyncComponent(() => import('./ProjectGanttCanvas.vue'))
const QuadrantComposite = defineAsyncComponent(() => import('./QuadrantComposite.vue'))
const RaciMatrixCanvas = defineAsyncComponent(() => import('./RaciMatrixCanvas.vue'))
const RiceCanvas = defineAsyncComponent(() => import('./RiceCanvas.vue'))
const RoiDecisionCanvas = defineAsyncComponent(() => import('./RoiDecisionCanvas.vue'))
const RoiTradeoffCanvas = defineAsyncComponent(() => import('./RoiTradeoffCanvas.vue'))
const SceneThreeHighCanvas = defineAsyncComponent(() => import('./SceneThreeHighCanvas.vue'))
const ScientificMeeting10pCanvas = defineAsyncComponent(() => import('./ScientificMeeting10pCanvas.vue'))
const ScientificMeetingCanvas = defineAsyncComponent(() => import('./ScientificMeetingCanvas.vue'))
const ScorecardCanvas = defineAsyncComponent(() => import('./ScorecardCanvas.vue'))
const SevenSCanvas = defineAsyncComponent(() => import('./SevenSCanvas.vue'))
const SoarCanvas = defineAsyncComponent(() => import('./SoarCanvas.vue'))
const StakeholderCanvas = defineAsyncComponent(() => import('./StakeholderCanvas.vue'))
const SwotCanvas = defineAsyncComponent(() => import('./SwotCanvas.vue'))
const TenCheckCanvas = defineAsyncComponent(() => import('./TenCheckCanvas.vue'))
const ThreeRingBasicsCanvas = defineAsyncComponent(() => import('./ThreeRingBasicsCanvas.vue'))
const TimeMatrixCanvas = defineAsyncComponent(() => import('./TimeMatrixCanvas.vue'))
const UnitModelQuadrantCanvas = defineAsyncComponent(() => import('./UnitModelQuadrantCanvas.vue'))
const ValueChainCanvas = defineAsyncComponent(() => import('./ValueChainCanvas.vue'))
const ValuePropositionCanvas = defineAsyncComponent(() => import('./ValuePropositionCanvas.vue'))
const VrioCanvas = defineAsyncComponent(() => import('./VrioCanvas.vue'))
const WorkStateZonesCanvas = defineAsyncComponent(() => import('./WorkStateZonesCanvas.vue'))
const YModelCanvas = defineAsyncComponent(() => import('./YModelCanvas.vue'))

/** 注册表里的一条模板。 */
export type CanvasTemplateEntry = {
  /** 模板标识（用于统计与调试）。 */
  key: string
  /** 模板组件。 */
  component: Component
  /** 判定：这份文档是不是这个模板。 */
  match: (doc: unknown, activeTemplateId?: string | null) => boolean
}

/** 全部画布模板（顺序即派发优先级）。 */
export const CANVAS_TEMPLATE_ENTRIES: CanvasTemplateEntry[] = [
  { key: 'dual-triangle-human-ai', component: DualTriangleHumanAiCanvas, match: (doc, templateId) => templateId === 'dual-triangle-human-ai' && isDualTriangleDoc(doc as never) },
  { key: 'dualDoc', component: DualTriangleCanvas, match: (doc) => isDualTriangleDoc(doc as never) },
  { key: 'yModelDoc', component: YModelCanvas, match: (doc) => isYModelDoc(doc as never) },
  { key: 'deliberateDoc', component: DeliberatePracticeCanvas, match: (doc) => isDeliberatePracticeDoc(doc as never) },
  { key: 'demandDoc', component: DemandTriangleCanvas, match: (doc) => isDemandTriangleDoc(doc as never) },
  { key: 'fiveStepDoc', component: FiveStepCanvas, match: (doc) => isFiveStepDoc(doc as never) },
  { key: 'fiveStepDivisionDoc', component: FiveStepDivisionCanvas, match: (doc) => isFiveStepDivisionDoc(doc as never) },
  { key: 'fiveStepBasicDoc', component: FiveStepBasicCanvas, match: (doc) => isFiveStepBasicDoc(doc as never) },
  { key: 'fiveStepAdvancedDoc', component: FiveStepAdvancedCanvas, match: (doc) => isFiveStepAdvancedDoc(doc as never) },
  { key: 'fiveStepProDoc', component: FiveStepProCanvas, match: (doc) => isFiveStepProDoc(doc as never) },
  { key: 'fiveStepChallengeDoc', component: FiveStepChallengeCanvas, match: (doc) => isFiveStepChallengeDoc(doc as never) },
  { key: 'aiTradeoffDoc', component: AiTradeoffCanvas, match: (doc) => isAiTradeoffDoc(doc as never) },
  { key: 'productContentDoc', component: ProductContentCanvas, match: (doc) => isProductContentDoc(doc as never) },
  { key: 'oscarDoc', component: OscarCanvas, match: (doc) => isOscarDoc(doc as never) },
  { key: 'industryAnalysisDoc', component: IndustryAnalysisCanvas, match: (doc) => isIndustryAnalysisDoc(doc as never) },
  { key: 'keyResistanceDoc', component: KeyResistanceCanvas, match: (doc) => isKeyResistanceDoc(doc as never) },
  { key: 'conversionTradeoffDoc', component: ConversionTradeoffCanvas, match: (doc) => isConversionTradeoffDoc(doc as never) },
  { key: 'industryForecastDoc', component: IndustryForecastCanvas, match: (doc) => isIndustryForecastDoc(doc as never) },
  { key: 'scientificMeetingDoc', component: ScientificMeetingCanvas, match: (doc) => isScientificMeetingDoc(doc as never) },
  { key: 'ipoDoc', component: IpoCanvas, match: (doc) => isIpoDoc(doc as never) },
  { key: 'incidentReviewDoc', component: IncidentReviewCanvas, match: (doc) => isIncidentReviewDoc(doc as never) },
  { key: 'annualSummaryDoc', component: AnnualSummaryCanvas, match: (doc) => isAnnualSummaryDoc(doc as never) },
  { key: 'periodSummaryDoc', component: PeriodSummaryCanvas, match: (doc) => isPeriodSummaryDoc(doc as never) },
  { key: 'deepReviewDoc', component: DeepReviewCanvas, match: (doc) => isDeepReviewDoc(doc as never) },
  { key: 'pmRetroValueDoc', component: PmRetroValueCanvas, match: (doc) => isPmRetroValueDoc(doc as never) },
  { key: 'roiTradeoffDoc', component: RoiTradeoffCanvas, match: (doc) => isRoiTradeoffDoc(doc as never) },
  { key: 'roiDecisionDoc', component: RoiDecisionCanvas, match: (doc) => isRoiDecisionDoc(doc as never) },
  { key: 'timeMatrixDoc', component: TimeMatrixCanvas, match: (doc) => isTimeMatrixDoc(doc as never) },
  { key: 'workStateZonesDoc', component: WorkStateZonesCanvas, match: (doc) => isWorkStateZonesDoc(doc as never) },
  { key: 'onlineOfflineCommDoc', component: OnlineOfflineCommCanvas, match: (doc) => isOnlineOfflineCommDoc(doc as never) },
  { key: 'unitModelQuadrantDoc', component: UnitModelQuadrantCanvas, match: (doc) => isUnitModelQuadrantDoc(doc as never) },
  { key: 'pmSensitivity6dDoc', component: PmSensitivity6dCanvas, match: (doc) => isPmSensitivity6dDoc(doc as never) },
  { key: 'pmCompetencyDoc', component: PmCompetencyCanvas, match: (doc) => isPmCompetencyDoc(doc as never) },
  { key: 'scientificMeeting10pDoc', component: ScientificMeeting10pCanvas, match: (doc) => isScientificMeeting10pDoc(doc as never) },
  { key: 'productFeatures5dDoc', component: ProductFeatures5dCanvas, match: (doc) => isProductFeatures5dDoc(doc as never) },
  { key: 'manjuTeardown5dDoc', component: ManjuTeardown5dCanvas, match: (doc) => isManjuTeardown5dDoc(doc as never) },
  { key: 'pmSolutionTriangleDoc', component: PmSolutionTriangleCanvas, match: (doc) => isPmSolutionTriangleDoc(doc as never) },
  { key: 'growthAssumptionsDoc', component: GrowthAssumptionsCanvas, match: (doc) => isGrowthAssumptionsDoc(doc as never) },
  { key: 'businessFormulaDoc', component: BusinessFormulaCanvas, match: (doc) => isBusinessFormulaDoc(doc as never) },
  { key: 'abcModelDoc', component: AbcModelCanvas, match: (doc) => isAbcModelDoc(doc as never) },
  { key: 'businessFormulaPatternsDoc', component: BusinessFormulaPatternsCanvas, match: (doc) => isBusinessFormulaPatternsDoc(doc as never) },
  { key: 'cultivationMountainDoc', component: CultivationMountainCanvas, match: (doc) => isCultivationMountainDoc(doc as never) },
  { key: 'hackerFiveStepsDoc', component: HackerFiveStepsCanvas, match: (doc) => isHackerFiveStepsDoc(doc as never) },
  { key: 'threeRingBasicsDoc', component: ThreeRingBasicsCanvas, match: (doc) => isThreeRingBasicsDoc(doc as never) },
  { key: 'leadershipTriangleDoc', component: LeadershipTriangleCanvas, match: (doc) => isLeadershipTriangleDoc(doc as never) },
  { key: 'contextSixElementsDoc', component: ContextSixElementsCanvas, match: (doc) => isContextSixElementsDoc(doc as never) },
  { key: 'projectGanttDoc', component: ProjectGanttCanvas, match: (doc) => isProjectGanttDoc(doc as never) },
  { key: 'raciMatrixDoc', component: RaciMatrixCanvas, match: (doc) => isRaciMatrixDoc(doc as never) },
  { key: 'dailyKanbanDoc', component: DailyKanbanCanvas, match: (doc) => isDailyKanbanDoc(doc as never) },
  { key: 'businessModelCanvasDoc', component: BusinessModelCanvas, match: (doc) => isBusinessModelCanvasDoc(doc as never) },
  { key: 'cashFlowDoc', component: CashFlowCanvas, match: (doc) => isCashFlowDoc(doc as never) },
  { key: 'swotDoc', component: SwotCanvas, match: (doc) => isSwotDoc(doc as never) },
  { key: 'leanCanvasDoc', component: LeanCanvas, match: (doc) => isLeanCanvasDoc(doc as never) },
  { key: 'valuePropositionDoc', component: ValuePropositionCanvas, match: (doc) => isValuePropositionDoc(doc as never) },
  { key: 'okrDoc', component: OkrCanvas, match: (doc) => isOkrDoc(doc as never) },
  { key: 'stakeholderDoc', component: StakeholderCanvas, match: (doc) => isStakeholderDoc(doc as never) },
  { key: 'pdcaDoc', component: PdcaCanvas, match: (doc) => isPdcaDoc(doc as never) },
  { key: 'fiveForcesDoc', component: FiveForcesCanvas, match: (doc) => isFiveForcesDoc(doc as never) },
  { key: 'incomeStatementDoc', component: IncomeStatementCanvas, match: (doc) => isIncomeStatementDoc(doc as never) },
  { key: 'pestleDoc', component: PestleCanvas, match: (doc) => isPestleDoc(doc as never) },
  { key: 'ansoffDoc', component: AnsoffCanvas, match: (doc) => isAnsoffDoc(doc as never) },
  { key: 'empathyDoc', component: EmpathyCanvas, match: (doc) => isEmpathyDoc(doc as never) },
  { key: 'marketingMixDoc', component: MarketingMixCanvas, match: (doc) => isMarketingMixDoc(doc as never) },
  { key: 'bcgDoc', component: BcgCanvas, match: (doc) => isBcgDoc(doc as never) },
  { key: 'scorecardDoc', component: ScorecardCanvas, match: (doc) => isScorecardDoc(doc as never) },
  { key: 'errcDoc', component: ErrcCanvas, match: (doc) => isErrcDoc(doc as never) },
  { key: 'aarrDoc', component: AarrCanvas, match: (doc) => isAarrDoc(doc as never) },
  { key: 'valueChainDoc', component: ValueChainCanvas, match: (doc) => isValueChainDoc(doc as never) },
  { key: 'sevenSDoc', component: SevenSCanvas, match: (doc) => isSevenSDoc(doc as never) },
  { key: 'riceDoc', component: RiceCanvas, match: (doc) => isRiceDoc(doc as never) },
  { key: 'breakEvenDoc', component: BreakEvenCanvas, match: (doc) => isBreakEvenDoc(doc as never) },
  { key: 'journeyDoc', component: JourneyCanvas, match: (doc) => isJourneyDoc(doc as never) },
  { key: 'kanoDoc', component: KanoCanvas, match: (doc) => isKanoDoc(doc as never) },
  { key: 'moscowDoc', component: MoscowCanvas, match: (doc) => isMoscowDoc(doc as never) },
  { key: 'impactEffortDoc', component: ImpactEffortCanvas, match: (doc) => isImpactEffortDoc(doc as never) },
  { key: 'vrioDoc', component: VrioCanvas, match: (doc) => isVrioDoc(doc as never) },
  { key: 'goldenCircleDoc', component: GoldenCircleCanvas, match: (doc) => isGoldenCircleDoc(doc as never) },
  { key: 'soarDoc', component: SoarCanvas, match: (doc) => isSoarDoc(doc as never) },
  { key: 'playingToWinDoc', component: PlayingToWinCanvas, match: (doc) => isPlayingToWinDoc(doc as never) },
  { key: 'tenCheckDoc', component: TenCheckCanvas, match: (doc) => isTenCheckDoc(doc as never) },
  { key: 'sceneThreeHighDoc', component: SceneThreeHighCanvas, match: (doc) => isSceneThreeHighDoc(doc as never) },
  { key: 'aiBoundaryDoc', component: AiBoundaryCanvas, match: (doc) => isAiBoundaryDoc(doc as never) },
  { key: 'fdeSheetDoc', component: FdeSheetCanvas, match: (doc) => isFdeSheetDoc(doc as never) },
  { key: 'quadrantDoc', component: QuadrantComposite, match: (doc) => isQuadrantDoc(doc as never) },

]

/**
 * 选出当前文档该用哪个模板。
 *
 * 返回 null 表示这份文档不是已知模板（调用方渲染空态）。
 */
export function pickCanvasTemplate(
  doc: unknown,
  activeTemplateId?: string | null,
): { key: string; component: Component; doc: unknown } | null {
  if (!doc) return null
  for (const entry of CANVAS_TEMPLATE_ENTRIES) {
    if (entry.match(doc, activeTemplateId)) {
      return { key: entry.key, component: entry.component, doc }
    }
  }
  return null
}
