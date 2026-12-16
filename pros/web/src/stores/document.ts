import { defineStore } from 'pinia'
import { ref, computed, toRaw, onScopeDispose } from 'vue'
import { normalizeCanvasTheme } from '../components/canvas/canvasChrome'
import { ApiError } from '../api/http'
import * as documentsApi from '../api/documents'
import type { AnyCanvasDocumentJSON } from '../api/documents'
import { documentTabs, type DocumentSaveNotice } from './documentTabs'
import { rememberRecentOpen } from '../utils/canvasTransfer'
import { normalizePageSize, readPageSize, writePageSizeMap } from '../utils/rtePageSize'
import { normalizePageMargin, writePageMargin, type PageMargin } from '../utils/rtePageMargin'
import { normalizePageChrome, writePageChrome, type StoredPageChrome } from '../utils/rtePageChrome'
import { readHeadingAutoNum, writeHeadingAutoNum } from '../utils/rteHeadingAutoNum'
import { migrateToolbarGroupButtons, writeToolbarGroupOrder } from '../utils/rteToolbarGroups'
import { writeCommentThreads, type CommentThread } from '../utils/rteCommentThreads'
import { writeRevisions, type PanelRevision } from '../utils/rteRevisions'
import {
  readMentionPermission,
  writeMentionPermission,
  type DirectoryPermission,
} from '../utils/rteDirectory'
import {
  writeToolbarGroupButtons,
  type ToolbarGroupButtonConfig,
} from '../utils/rteToolbarGroupButtons'
import { normalizeWatermark, writeWatermark, type PanelWatermark } from '../utils/rteWatermark'
import { normalizeOutboundPolicy, writeOutboundPolicy, type OutboundPolicy } from '../utils/rteOutbound'
import { writeAuditLog, type AuditEvent } from '../utils/rteAudit'
import {
  NonRetryableSaveError,
  createIsolatedSaveQueue,
  type SaveQueue,
} from '../utils/rteSaveQueue'
import { getToken } from '../api/http'
import { NODE_GRAPH_TYPE } from '../types/nodeGraph'
import type {
  BlockCanvasDocumentJSON,
  CanvasDocumentJSON,
  CanvasTheme,
  DualTriangleBlockId,
  DualTriangleDocumentJSON,
  QuadrantDocumentJSON,
  QuadrantItem,
  QuadrantItemStyle,
  QuadrantPosition,
  YModelDocumentJSON,
  DeliberatePracticeDocumentJSON,
  DeliberatePracticeBlockId,
  DemandTriangleDocumentJSON,
  DemandTriangleDirection,
  DemandTriangleScores,
  DemandTriangleNotesBlock,
  FiveStepDocumentJSON,
  FiveStepDivisionDocumentJSON,
  FiveStepBasicDocumentJSON,
  FiveStepAdvancedDocumentJSON,
  FiveStepProDocumentJSON,
  FiveStepChallengeDocumentJSON,
  FiveStepFamilyDocumentJSON,
  AiTradeoffDocumentJSON,
  ProductContentDocumentJSON,
  OscarDocumentJSON,
  IndustryAnalysisDocumentJSON,
  KeyResistanceDocumentJSON,
  KeyResistanceCellKey,
  KeyResistanceRow,
  ConversionTradeoffDocumentJSON,
  ConversionTradeoffCellKey,
  ConversionTradeoffRow,
  IndustryForecastDocumentJSON,
  ScientificMeetingDocumentJSON,
  IpoDocumentJSON,
  IpoBlockId,
  IncidentReviewDocumentJSON,
  IncidentReviewTimelineRow,
  AnnualSummaryDocumentJSON,
  PeriodSummaryDocumentJSON,
  DeepReviewDocumentJSON,
  PmRetroValueDocumentJSON,
  RoiTradeoffDocumentJSON,
  RoiDecisionDocumentJSON,
  RoiDecisionRow,
  RoiDecisionFixedBlockId,
  RoiDecisionChoice,
  RoiDecisionVerdict,
  TimeMatrixDocumentJSON,
  WorkStateZonesDocumentJSON,
  OnlineOfflineCommDocumentJSON,
  UnitModelQuadrantDocumentJSON,
  PmSensitivity6dDocumentJSON,
  PmSensitivity6dAxisId,
  PmSensitivity6dScores,
  PmCompetencyDocumentJSON,
  PmCompetencyAxisId,
  PmCompetencyScores,
  ScientificMeeting10pDocumentJSON,
  ScientificMeeting10pAxisId,
  ScientificMeeting10pScores,
  ProductFeatures5dDocumentJSON,
  ProductFeatures5dAxisId,
  ProductFeatures5dScores,
  ManjuTeardown5dDocumentJSON,
  ManjuTeardown5dAxisId,
  ManjuTeardown5dScores,
  PmSolutionTriangleDocumentJSON,
  PmSolutionTriangleAxisId,
  PmSolutionTriangleScores,
  GrowthAssumptionsDocumentJSON,
  GrowthAssumptionsCellKey,
  GrowthAssumptionsRow,
  BusinessFormulaDocumentJSON,
  AbcModelDocumentJSON,
  BusinessFormulaPatternsDocumentJSON,
  CultivationMountainDocumentJSON,
  HackerFiveStepsDocumentJSON,
  ThreeRingBasicsDocumentJSON,
  ThreeRingBasicsRegionId,
  LeadershipTriangleDocumentJSON,
  LeadershipTriangleRegionId,
  ContextSixElementsDocumentJSON,
  ProjectGanttDocumentJSON,
  RaciMatrixDocumentJSON,
  DailyKanbanDocumentJSON,
  BusinessModelCanvasDocumentJSON,
  CashFlowDocumentJSON,
  SwotDocumentJSON,
  LeanCanvasDocumentJSON,
  ValuePropositionDocumentJSON,
  OkrDocumentJSON,
  StakeholderDocumentJSON,
  PdcaDocumentJSON,
  FiveForcesDocumentJSON,
  IncomeStatementDocumentJSON,
  PestleDocumentJSON,
  AnsoffDocumentJSON,
  EmpathyDocumentJSON,
  MarketingMixDocumentJSON,
  BcgDocumentJSON,
  ScorecardDocumentJSON,
  ErrcDocumentJSON,
  AarrDocumentJSON,
  ValueChainDocumentJSON,
  SevenSDocumentJSON,
  RiceDocumentJSON,
  BreakEvenDocumentJSON,
  JourneyDocumentJSON,
  KanoDocumentJSON,
  MoscowDocumentJSON,
  ImpactEffortDocumentJSON,
  VrioDocumentJSON,
  GoldenCircleDocumentJSON,
  SoarDocumentJSON,
  PlayingToWinDocumentJSON,
  TenCheckDocumentJSON,
  SceneThreeHighDocumentJSON,
  AiBoundaryDocumentJSON,
  PanelAttachment,
  AttachmentsByPanelId,
} from '../types/canvas'
import {
  demandTriangleNotesBlockId,
  parseDemandTriangleNotesDirId,
  isAiTradeoffDoc,
  isBlockCanvasDoc,
  isHackerFiveStepsDoc,
  isDeliberatePracticeDoc,
  isDemandTriangleDoc,
  isPmSensitivity6dDoc,
  isPmCompetencyDoc,
  isScientificMeeting10pDoc,
  isProductFeatures5dDoc,
  isManjuTeardown5dDoc,
  isPmSolutionTriangleDoc,
  isIpoDoc,
  isDualTriangleDoc,
  isFiveStepDoc,
  isFiveStepDivisionDoc,
  isFiveStepBasicDoc,
  isFiveStepAdvancedDoc,
  isFiveStepProDoc,
  isFiveStepChallengeDoc,
  isFiveStepFamilyDoc,
  isIndustryAnalysisDoc,
  isIndustryForecastDoc,
  isKeyResistanceDoc,
  isConversionTradeoffDoc,
  isRoiDecisionDoc,
  isOscarDoc,
  isProductContentDoc,
  isQuadrantDoc,
  isScientificMeetingDoc,
  isYModelDoc,
  isIncidentReviewDoc,
  isAnnualSummaryDoc,
  isPeriodSummaryDoc,
  isDeepReviewDoc,
  isGrowthAssumptionsDoc,
  isThreeRingBasicsDoc,
  isLeadershipTriangleDoc,
  isContextSixElementsDoc,
  isSwotDoc,
  isLeanCanvasDoc,
  isValuePropositionDoc,
  isStakeholderDoc,
  isPdcaDoc,
  isFiveForcesDoc,
  isPestleDoc,
  isAnsoffDoc,
  isEmpathyDoc,
  isMarketingMixDoc,
  isBcgDoc,
  isScorecardDoc,
  isErrcDoc,
  isAarrDoc,
  isValueChainDoc,
  isSevenSDoc,
  isJourneyDoc,
  isKanoDoc,
  isMoscowDoc,
  isImpactEffortDoc,
  isVrioDoc,
  isGoldenCircleDoc,
  isSoarDoc,
  isPlayingToWinDoc,
  isSceneThreeHighDoc,
  isFdeSheetDoc,
  isBusinessModelCanvasDoc,
  coerceYModelDoc,
  normalizeYModelDoc,
} from '../types/canvas'
import dualTriangleTemplate from '../templates/dual-triangle-v1.json'
import dualTriangleHumanAiTemplate from '../templates/dual-triangle-human-ai-v1.json'
import starQuadrantTemplate from '../templates/star-quadrant-v1.json'
import yModelTemplate from '../templates/y-model-v1.json'
import deliberatePracticeTemplate from '../templates/deliberate-practice-v1.json'
import demandTriangleTemplate from '../templates/demand-triangle-v1.json'
import fiveStepTemplate from '../templates/five-step-v1.json'
import fiveStepDivisionTemplate from '../templates/five-step-division-v1.json'
import fiveStepBasicTemplate from '../templates/five-step-basic-v1.json'
import fiveStepAdvancedTemplate from '../templates/five-step-advanced-v1.json'
import fiveStepProTemplate from '../templates/five-step-pro-v1.json'
import fiveStepChallengeTemplate from '../templates/five-step-challenge-v1.json'
import aiTradeoffTemplate from '../templates/ai-tradeoff-v1.json'
import productContentTemplate from '../templates/product-content-v1.json'
import oscarTemplate from '../templates/oscar-v1.json'
import industryAnalysisTemplate from '../templates/industry-analysis-v1.json'
import keyResistanceTemplate from '../templates/key-resistance-v1.json'
import conversionTradeoffTemplate from '../templates/conversion-tradeoff-v1.json'
import industryForecastTemplate from '../templates/industry-forecast-v1.json'
import scientificMeetingTemplate from '../templates/scientific-meeting-v1.json'
import ipoTemplate from '../templates/ipo-v1.json'
import incidentReviewTemplate from '../templates/incident-review-v1.json'
import annualSummaryTemplate from '../templates/annual-summary-v1.json'
import weeklySummaryTemplate from '../templates/weekly-summary-v1.json'
import monthlySummaryTemplate from '../templates/monthly-summary-v1.json'
import quarterlySummaryTemplate from '../templates/quarterly-summary-v1.json'
import deepReviewTemplate from '../templates/deep-review-v1.json'
import pmRetroValueTemplate from '../templates/pm-retro-value-v1.json'
import roiTradeoffTemplate from '../templates/roi-tradeoff-v1.json'
import roiDecisionTemplate from '../templates/roi-decision-v1.json'
import timeMatrixTemplate from '../templates/time-matrix-v1.json'
import workStateZonesTemplate from '../templates/work-state-zones-v1.json'
import onlineOfflineCommTemplate from '../templates/online-offline-comm-v1.json'
import unitModelQuadrantTemplate from '../templates/unit-model-quadrant-v1.json'
import pmSensitivity6dTemplate from '../templates/pm-sensitivity-6d-v1.json'
import pmCompetencyTemplate from '../templates/pm-competency-v1.json'
import scientificMeeting10pTemplate from '../templates/scientific-meeting-10p-v1.json'
import productFeatures5dTemplate from '../templates/product-features-5d-v1.json'
import manjuTeardown5dTemplate from '../templates/manju-teardown-5d-v1.json'
import pmSolutionTriangleTemplate from '../templates/pm-solution-triangle-v1.json'
import growthAssumptionsTemplate from '../templates/growth-assumptions-v1.json'
import businessFormulaTemplate from '../templates/business-formula-v1.json'
import abcModelTemplate from '../templates/abc-model-v1.json'
import businessFormulaPatternsTemplate from '../templates/business-formula-patterns-v1.json'
import cultivationMountainTemplate from '../templates/cultivation-mountain-v1.json'
import hackerFiveStepsTemplate from '../templates/hacker-five-steps-v1.json'
import threeRingBasicsTemplate from '../templates/three-ring-basics-v1.json'
import leadershipTriangleTemplate from '../templates/leadership-triangle-v1.json'
import contextSixElementsTemplate, {
  buildContextSixElementsItems,
} from '../templates/context-six-elements-v1'
import projectGanttTemplate from '../templates/project-gantt-v1.json'
import raciMatrixTemplate from '../templates/raci-matrix-v1.json'
import dailyKanbanTemplate from '../templates/daily-kanban-v1.json'
import businessModelCanvasTemplate from '../templates/business-model-canvas-v1.json'
import cashFlowTemplate from '../templates/cash-flow-v1.json'
import swotTemplate from '../templates/swot-v1.json'
import leanCanvasTemplate from '../templates/lean-canvas-v1.json'
import valuePropositionTemplate from '../templates/value-proposition-v1.json'
import okrTemplate from '../templates/okr-v1.json'
import stakeholderTemplate from '../templates/stakeholder-map-v1.json'
import pdcaTemplate from '../templates/pdca-v1.json'
import fiveForcesTemplate from '../templates/five-forces-v1.json'
import incomeStatementTemplate from '../templates/income-statement-v1.json'
import pestleTemplate from '../templates/pestle-v1.json'
import ansoffTemplate from '../templates/ansoff-v1.json'
import empathyTemplate from '../templates/empathy-map-v1.json'
import marketingMixTemplate from '../templates/marketing-mix-v1.json'
import bcgTemplate from '../templates/bcg-v1.json'
import scorecardTemplate from '../templates/balanced-scorecard-v1.json'
import errcTemplate from '../templates/errc-v1.json'
import aarrTemplate from '../templates/aarr-v1.json'
import valueChainTemplate from '../templates/value-chain-v1.json'
import sevenSTemplate from '../templates/seven-s-v1.json'
import riceTemplate from '../templates/rice-v1.json'
import breakEvenTemplate from '../templates/break-even-v1.json'
import journeyTemplate from '../templates/customer-journey-v1.json'
import kanoTemplate from '../templates/kano-v1.json'
import moscowTemplate from '../templates/moscow-v1.json'
import impactEffortTemplate from '../templates/impact-effort-v1.json'
import vrioTemplate from '../templates/vrio-v1.json'
import goldenCircleTemplate from '../templates/golden-circle-v1.json'
import soarTemplate from '../templates/soar-v1.json'
import playingToWinTemplate from '../templates/playing-to-win-v1.json'
import tenCheckTemplate from '../templates/ten-check-v1.json'
import sceneThreeHighTemplate from '../templates/scene-three-high-v1.json'
import aiBoundaryTemplate from '../templates/ai-boundary-v1.json'
import fdeReliableQuadrantTemplate from '../templates/fde-reliable-quadrant-v1.json'
import { FDE_SHEET_META, FDE_SHEET_TEMPLATES, type FdeSheetId } from '../templates/fdeSheets'
import { isLegacySceneSeed, upgradeSceneScoresToHundred } from '../utils/sceneThreeHigh'
import { resolveCanvasTemplateId } from '../utils/templateId'
import { CONTEXT_SIX_ELEMENTS_BLOCK_ID } from '../utils/contextSixElements'

export type TemplateId =
  | 'dual-triangle'
  | 'dual-triangle-human-ai'
  | 'star-quadrant'
  | 'y-model'
  | 'deliberate-practice'
  | 'demand-triangle'
  | 'five-step-basic'
  | 'five-step-division'
  | 'five-step-advanced'
  | 'five-step-pro'
  | 'five-step-challenge'
  | 'five-step'
  | 'ai-tradeoff'
  | 'product-content'
  | 'oscar'
  | 'industry-analysis'
  | 'key-resistance'
  | 'conversion-tradeoff'
  | 'industry-forecast'
  | 'scientific-meeting'
  | 'ipo'
  | 'incident-review'
  | 'annual-summary'
  | 'weekly-summary'
  | 'monthly-summary'
  | 'quarterly-summary'
  | 'deep-review'
  | 'pm-retro-value'
  | 'roi-tradeoff'
  | 'roi-decision'
  | 'time-matrix'
  | 'work-state-zones'
  | 'online-offline-comm'
  | 'unit-model-quadrant'
  | 'pm-sensitivity-6d'
  | 'pm-competency'
  | 'scientific-meeting-10p'
  | 'product-features-5d'
  | 'manju-teardown-5d'
  | 'pm-solution-triangle'
  | 'growth-assumptions'
  | 'business-formula'
  | 'abc-model'
  | 'business-formula-patterns'
  | 'cultivation-mountain'
  | 'hacker-five-steps'
  | 'three-ring-basics'
  | 'leadership-triangle'
  | 'context-six-elements'
  | 'project-gantt'
  | 'raci-matrix'
  | 'daily-kanban'
  | 'business-model-canvas'
  | 'cash-flow'
  | 'swot'
  | 'lean-canvas'
  | 'value-proposition'
  | 'okr'
  | 'stakeholder-map'
  | 'pdca'
  | 'five-forces'
  | 'income-statement'
  | 'pestle'
  | 'ansoff'
  | 'empathy-map'
  | 'marketing-mix'
  | 'bcg'
  | 'balanced-scorecard'
  | 'errc'
  | 'aarr'
  | 'value-chain'
  | 'seven-s'
  | 'rice'
  | 'break-even'
  | 'customer-journey'
  | 'kano'
  | 'moscow'
  | 'impact-effort'
  | 'vrio'
  | 'golden-circle'
  | 'soar'
  | 'playing-to-win'
  | 'ten-check'
  | 'scene-three-high'
  | 'ai-boundary'
  | 'fde-reliable-quadrant'
  | FdeSheetId

export const TEMPLATES: Record<TemplateId, CanvasDocumentJSON> = {
  'dual-triangle': dualTriangleTemplate as DualTriangleDocumentJSON,
  'dual-triangle-human-ai':
    dualTriangleHumanAiTemplate as DualTriangleDocumentJSON,
  'star-quadrant': starQuadrantTemplate as QuadrantDocumentJSON,
  'y-model': yModelTemplate as YModelDocumentJSON,
  'deliberate-practice':
    deliberatePracticeTemplate as DeliberatePracticeDocumentJSON,
  'demand-triangle': demandTriangleTemplate as DemandTriangleDocumentJSON,
  'five-step-basic': fiveStepBasicTemplate as FiveStepBasicDocumentJSON,
  'five-step-division': fiveStepDivisionTemplate as FiveStepDivisionDocumentJSON,
  'five-step-advanced': fiveStepAdvancedTemplate as FiveStepAdvancedDocumentJSON,
  'five-step-pro': fiveStepProTemplate as FiveStepProDocumentJSON,
  'five-step-challenge': fiveStepChallengeTemplate as FiveStepChallengeDocumentJSON,
  'five-step': fiveStepTemplate as FiveStepDocumentJSON,
  'ai-tradeoff': aiTradeoffTemplate as AiTradeoffDocumentJSON,
  'product-content': productContentTemplate as ProductContentDocumentJSON,
  oscar: oscarTemplate as OscarDocumentJSON,
  'industry-analysis': industryAnalysisTemplate as IndustryAnalysisDocumentJSON,
  'key-resistance': keyResistanceTemplate as KeyResistanceDocumentJSON,
  'conversion-tradeoff': conversionTradeoffTemplate as ConversionTradeoffDocumentJSON,
  'industry-forecast': industryForecastTemplate as IndustryForecastDocumentJSON,
  'scientific-meeting': scientificMeetingTemplate as ScientificMeetingDocumentJSON,
  ipo: ipoTemplate as IpoDocumentJSON,
  'incident-review': incidentReviewTemplate as IncidentReviewDocumentJSON,
  'annual-summary': annualSummaryTemplate as AnnualSummaryDocumentJSON,
  'weekly-summary': weeklySummaryTemplate as PeriodSummaryDocumentJSON,
  'monthly-summary': monthlySummaryTemplate as PeriodSummaryDocumentJSON,
  'quarterly-summary': quarterlySummaryTemplate as PeriodSummaryDocumentJSON,
  'deep-review': deepReviewTemplate as DeepReviewDocumentJSON,
  'pm-retro-value': pmRetroValueTemplate as PmRetroValueDocumentJSON,
  'roi-tradeoff': roiTradeoffTemplate as RoiTradeoffDocumentJSON,
  'roi-decision': roiDecisionTemplate as RoiDecisionDocumentJSON,
  'time-matrix': timeMatrixTemplate as TimeMatrixDocumentJSON,
  'work-state-zones': workStateZonesTemplate as WorkStateZonesDocumentJSON,
  'online-offline-comm': onlineOfflineCommTemplate as OnlineOfflineCommDocumentJSON,
  'unit-model-quadrant': unitModelQuadrantTemplate as UnitModelQuadrantDocumentJSON,
  'pm-sensitivity-6d': pmSensitivity6dTemplate as PmSensitivity6dDocumentJSON,
  'pm-competency': pmCompetencyTemplate as PmCompetencyDocumentJSON,
  'scientific-meeting-10p': scientificMeeting10pTemplate as ScientificMeeting10pDocumentJSON,
  'product-features-5d': productFeatures5dTemplate as ProductFeatures5dDocumentJSON,
  'manju-teardown-5d': manjuTeardown5dTemplate as ManjuTeardown5dDocumentJSON,
  'pm-solution-triangle': pmSolutionTriangleTemplate as PmSolutionTriangleDocumentJSON,
  'growth-assumptions': growthAssumptionsTemplate as GrowthAssumptionsDocumentJSON,
  'business-formula': businessFormulaTemplate as BusinessFormulaDocumentJSON,
  'abc-model': abcModelTemplate as AbcModelDocumentJSON,
  'business-formula-patterns':
    businessFormulaPatternsTemplate as BusinessFormulaPatternsDocumentJSON,
  'cultivation-mountain':
    cultivationMountainTemplate as CultivationMountainDocumentJSON,
  'hacker-five-steps': hackerFiveStepsTemplate as HackerFiveStepsDocumentJSON,
  'three-ring-basics':
    threeRingBasicsTemplate as ThreeRingBasicsDocumentJSON,
  'leadership-triangle':
    leadershipTriangleTemplate as LeadershipTriangleDocumentJSON,
  'context-six-elements':
    contextSixElementsTemplate as ContextSixElementsDocumentJSON,
  'project-gantt': projectGanttTemplate as ProjectGanttDocumentJSON,
  'raci-matrix': raciMatrixTemplate as RaciMatrixDocumentJSON,
  'daily-kanban': dailyKanbanTemplate as DailyKanbanDocumentJSON,
  'business-model-canvas': businessModelCanvasTemplate as BusinessModelCanvasDocumentJSON,
  'cash-flow': cashFlowTemplate as CashFlowDocumentJSON,
  swot: swotTemplate as SwotDocumentJSON,
  'lean-canvas': leanCanvasTemplate as LeanCanvasDocumentJSON,
  'value-proposition': valuePropositionTemplate as ValuePropositionDocumentJSON,
  okr: okrTemplate as OkrDocumentJSON,
  'stakeholder-map': stakeholderTemplate as StakeholderDocumentJSON,
  pdca: pdcaTemplate as PdcaDocumentJSON,
  'five-forces': fiveForcesTemplate as FiveForcesDocumentJSON,
  'income-statement': incomeStatementTemplate as IncomeStatementDocumentJSON,
  pestle: pestleTemplate as PestleDocumentJSON,
  ansoff: ansoffTemplate as AnsoffDocumentJSON,
  'empathy-map': empathyTemplate as EmpathyDocumentJSON,
  'marketing-mix': marketingMixTemplate as MarketingMixDocumentJSON,
  bcg: bcgTemplate as BcgDocumentJSON,
  'balanced-scorecard': scorecardTemplate as ScorecardDocumentJSON,
  errc: errcTemplate as ErrcDocumentJSON,
  aarr: aarrTemplate as AarrDocumentJSON,
  'value-chain': valueChainTemplate as ValueChainDocumentJSON,
  'seven-s': sevenSTemplate as SevenSDocumentJSON,
  rice: riceTemplate as RiceDocumentJSON,
  'break-even': breakEvenTemplate as BreakEvenDocumentJSON,
  'customer-journey': journeyTemplate as JourneyDocumentJSON,
  kano: kanoTemplate as KanoDocumentJSON,
  moscow: moscowTemplate as MoscowDocumentJSON,
  'impact-effort': impactEffortTemplate as ImpactEffortDocumentJSON,
  vrio: vrioTemplate as VrioDocumentJSON,
  'golden-circle': goldenCircleTemplate as GoldenCircleDocumentJSON,
  soar: soarTemplate as SoarDocumentJSON,
  'playing-to-win': playingToWinTemplate as PlayingToWinDocumentJSON,
  'ten-check': tenCheckTemplate as TenCheckDocumentJSON,
  'scene-three-high': sceneThreeHighTemplate as SceneThreeHighDocumentJSON,
  'ai-boundary': aiBoundaryTemplate as AiBoundaryDocumentJSON,
  'fde-reliable-quadrant': fdeReliableQuadrantTemplate as QuadrantDocumentJSON,
  ...FDE_SHEET_TEMPLATES,
}

export function isTemplateId(id: string): id is TemplateId {
  return id in TEMPLATES
}

/** 地址里的模板 id。ai-boundary-4734 这种带数字后缀的仍打开 ai-boundary。 */
export function resolveTemplateId(raw: string | null | undefined): TemplateId | null {
  return resolveCanvasTemplateId(raw, isTemplateId) as TemplateId | null
}


/** Deep-clone plain canvas JSON. Vue proxies are not structuredClone-safe. */
function cloneDoc<T>(value: T): T {
  return JSON.parse(JSON.stringify(toRaw(value as object))) as T
}

/**
 * 本地草稿必须按「用户 + 文档」隔离。
 *
 * 旧实现只按模板 id 存，导致同一模板下的多篇云端文档共用一份草稿；
 * 键里也没有用户 id，同一浏览器切换账号后可能读到上一个账号的内容。
 */
const DRAFT_OWNER_KEY = 'metamatrix:draft-owner'
const AUTH_USER_KEY = 'metamatrix:auth:user'

/** 当前登录用户 id；未登录时用 anon，保证游客草稿也只归游客。 */
function currentUserScope(): string {
  try {
    const raw = localStorage.getItem(AUTH_USER_KEY)
    if (!raw) return 'anon'
    const parsed = JSON.parse(raw) as { id?: string }
    return parsed?.id || 'anon'
  } catch {
    return 'anon'
  }
}

/** 草稿分区：已建档文档用 doc:<id>，未建档草稿用 template:<模板>。 */
export function draftCacheId(
  templateId: string | null | undefined,
  documentId: string | null | undefined,
): string {
  if (documentId) return `doc:${documentId}`
  return `template:${templateId || 'unknown'}`
}

export function draftContentKey(userScope: string, cacheId: string): string {
  return `metamatrix:doc:${userScope}:${cacheId}`
}

export function draftMetaKey(userScope: string, cacheId: string): string {
  return `metamatrix:doc-meta:${userScope}:${cacheId}`
}

export function draftConflictKey(userScope: string, documentId: string): string {
  return `metamatrix:save-conflict:${userScope}:${documentId}`
}

/**
 * 升级兼容：第一次运行新版本时允许读取旧的无用户前缀草稿。
 *
 * 记录一个 owner 标记后就不再跨用户回退，避免切账号时把别人的草稿
 * 当成自己的内容。这样老用户不会因为换键静默丢草稿，新用户也不会串号。
 */
function legacyDraftsUsable(): boolean {
  try {
    const owner = localStorage.getItem(DRAFT_OWNER_KEY)
    if (!owner) {
      localStorage.setItem(DRAFT_OWNER_KEY, currentUserScope())
      return true
    }
    return owner === currentUserScope()
  } catch {
    return false
  }
}

/** Blank canvas JSON for a template, without touching the open document. */
export function cloneTemplate(templateId: TemplateId): CanvasDocumentJSON {
  return cloneDoc(TEMPLATES[templateId]) as CanvasDocumentJSON
}

/** 旧「人类-AI 双三角」模板里的示例条目。原文未改时清掉，让格子回到参考图的空白可填区。 */
const LEGACY_HAI_SEED_TEXTS = new Set([
  '1. AI先理解，后提问',
  '1. 个人场景',
  '2. 业务场景',
  '3. 公司场景',
  '1. Truman美好想象',
  '2. 优秀的教练辅导过程',
  '3. 课上的ROI最佳实践案例',
  '1. 工作流：辅导工作流 #难',
  '2. ROI模型：投入产出分析',
  '3. 科学决策三角形：深度高度宽度',
  '4. 决策深度：简单定性，区间定量，定量公式',
  '1. 提示词',
  '2. Agent多轮打磨',
  '1. 理想案例推演（流程具体化）',
  '2. 课程方法论Datapack',
  '3. 沟通话术Datapack',
  '4. 停车场模型Datapack',
  '5. todolist+Not todolisst',
])

function plainItemText(text: string): string {
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function isLegacyHumanAiSeed(item: QuadrantItem): boolean {
  return (
    item.id.startsWith('item_hai_') &&
    LEGACY_HAI_SEED_TEXTS.has(plainItemText(item.text))
  )
}

/** 旧模板把主题名写在 keyword 上；这些值升级为内容主题词，用户改过的词保留。 */
const LEGACY_HAI_KEYWORDS = new Set([
  '创造力',
  '场景',
  '审美',
  '体系',
  '基本功',
  '数据',
  '审美❤️',
  '体系❤️',
  '数据❤️',
])

function humanAiContentKeyword(
  existing: string | undefined,
  fallback: string,
): string {
  const raw = (existing ?? '').trim()
  const plain = raw.replace(/❤|❤️/g, '').trim()
  if (!plain || LEGACY_HAI_KEYWORDS.has(raw) || LEGACY_HAI_KEYWORDS.has(plain)) {
    return fallback
  }
  return raw
}

/**
 * 人类-AI 表格式画布：抬头与配色跟模板走，内容主题词和正文保留用户修改。
 * 几何双三角（另一份模板）不走这里。
 */
function normalizeHumanAiDualTriangleDoc(
  doc: DualTriangleDocumentJSON,
): DualTriangleDocumentJSON {
  const template = dualTriangleHumanAiTemplate as DualTriangleDocumentJSON
  const byId = new Map(doc.blocks.map((b) => [b.id, b]))
  const blocks = template.blocks.map((tb) => {
    const existing = byId.get(tb.id)
    if (!existing) return cloneDoc(tb)
    const items = (Array.isArray(existing.items) ? existing.items : []).filter(
      (it) => !isLegacyHumanAiSeed(it),
    )
    return {
      ...existing,
      side: tb.side,
      title: tb.title,
      subtitle: tb.subtitle,
      keyword: humanAiContentKeyword(existing.keyword, tb.keyword),
      accentColor: tb.accentColor,
      backgroundColor: tb.backgroundColor,
      watermarkIcon: tb.watermarkIcon,
      items,
    }
  })
  const hasFooter =
    !!doc.footer?.lead?.trim() &&
    !!doc.footer.reminders?.some((line) => line.trim())
  return {
    ...doc,
    footer: hasFooter ? doc.footer : template.footer,
    blocks,
  }
}


export type TemplateCategory = 'method' | 'growth' | 'industry' | 'org' | 'review' | 'fde'

export const CATEGORY_LABELS: Record<TemplateCategory, string> = {
  method: '方法框架',
  growth: '产品与经营',
  industry: '行业与竞争',
  org: '项目与组织',
  review: '复盘总结',
  fde: 'FDE',
}

export const TEMPLATE_META: Record<
  TemplateId,
  { name: string; badge: string; description: string; category: TemplateCategory }
> = {
  'dual-triangle': {
    name: '双三角构建梳理',
    badge: '双三角 · MVP',
    description: '人类三角 × AI 三角，梳理创造力、场景与系统能力闭环。',
    category: 'method',
  },
  'dual-triangle-human-ai': {
    name: '一堂 AI 双三角',
    badge: '双三角 · 预判',
    description:
      '3×2 梳理与预判画布：AI 侧（场景、数据、基本功）与人类侧（审美、体系、创造力），用于判断 AI 场景落地的潜力。',
    category: 'method',
  },
  'star-quadrant': {
    name: 'STAR 四象限',
    badge: 'STAR · MVP',
    description: 'Seek / Try / Act / Reflect 四象限，个人与组织的上下限探索。',
    category: 'method',
  },
  'y-model': {
    name: '一堂Y模型：无限进步画布',
    badge: 'Y模型 · 科学成事',
    description:
      '科学成事道路：理论 × 事实驱动「我的认知」，知行合一解决真正问题，并配套组织管理工具。',
    category: 'method',
  },
  'deliberate-practice': {
    name: '刻意练习',
    badge: '刻意练习 · MVP',
    description: '固定套路 → 非舒适区 → 及时反馈，以大量重复驱动持续进步。',
    category: 'method',
  },
  'demand-triangle': {
    name: '需求评估三角形',
    badge: '需求评估 · MVP',
    description: '普遍性 × 频次 × 刚性三维雷达，叠加对比多个业务方向的需求强度。',
    category: 'method',
  },
  'five-step-basic': {
    name: '五步法（基础版）',
    badge: '五步法 · 基础',
    description: '系列入门：需求 → 解决方案 → 商业模式 → 增长 → 壁垒，五列等宽空白画布，格内直接填写。',
    category: 'growth',
  },
  'five-step-division': {
    name: '五步法（分工版）',
    badge: '五步法 · 分工',
    description: '系列分工：五列步骤 × 定性取舍 / 定量测量 / 团队分工，十五格协同拆解。',
    category: 'growth',
  },
  'five-step-advanced': {
    name: '五步法（提高版）',
    badge: '五步法 · 提高',
    description: '系列提高：分区固定标题 + 每区一块可编辑富文本，含红色「非*」对照。',
    category: 'growth',
  },
  'five-step-pro': {
    name: '五步法（进阶版）',
    badge: '五步法 · 进阶',
    description: '系列进阶：每个 ● 提示独立可最大化富文本，黑字固定标签在外，红色「非*」对照。',
    category: 'growth',
  },
  'five-step-challenge': {
    name: '五步法（挑战版）',
    badge: '五步法 · 挑战',
    description: '系列挑战：假设 + 五步六列，附图方法全文预填可改富文本（紫方法名 / 橙非* / 蓝要点）。',
    category: 'growth',
  },
  'five-step': {
    name: '五步法（原版）',
    badge: '五步法 · 原版',
    description: '系列原版：需求 → 解决方案 → 商业模式 → 增长 → 壁垒，定性定量一体的方法论画布。',
    category: 'growth',
  },
  'ai-tradeoff': {
    name: 'AI场景取舍评估',
    badge: '取舍评估 · MVP',
    description: '价值侧 × 成本侧二维取舍，用 1-10 分与事实论证筛选值得做的 AI 场景。',
    category: 'method',
  },
  'product-content': {
    name: '产品内核画布',
    badge: '产品内核 · MVP',
    description: '用户 × 核心指标，加法备选与减法内核假设，并用验证手段迭代认知。',
    category: 'growth',
  },
  oscar: {
    name: 'OSCAR调研画布',
    badge: 'OSCAR · MVP',
    description: '目标 → 范围 → 清单 → 获取 → 用好情报，结构化调研闭环。',
    category: 'industry',
  },
  'industry-analysis': {
    name: '行业分析画布',
    badge: '行业分析 · MVP',
    description: '产业链拆解、变化洞察、稳态预判，叠加周期、天花板与集中度判断。',
    category: 'industry',
  },
  'key-resistance': {
    name: '关键阻力分析画布',
    badge: '关键阻力 · MVP',
    description: '阻力假设 × 消除假设 × 策略文案，动态多行拆解关键转化阻力。',
    category: 'method',
  },
  'conversion-tradeoff': {
    name: '转化率取舍画布',
    badge: '转化取舍 · MVP',
    description: '优先级 × 动力 × 阻力 × 触点，动态多行拆解转化率取舍。',
    category: 'growth',
  },
  'industry-forecast': {
    name: '行业预判分析框架',
    badge: '行业预判 · MVP',
    description: '六步行业预判：产业链、变化、稳态B点、周期、天花板与集中度。',
    category: 'industry',
  },
  'scientific-meeting': {
    name: '科学开会思考',
    badge: '科学开会 · MVP',
    description: '目标 → 原则 → 关键流程，用结构化三栏梳理高效会议。',
    category: 'org',
  },
  ipo: {
    name: 'IPO梳理画布',
    badge: 'IPO · MVP',
    description: '输入 → 处理 → 输出，叠加目标、模型与反馈闭环的 IPO 梳理画布。',
    category: 'org',
  },
  'incident-review': {
    name: '故障复盘',
    badge: '故障复盘 · MVP',
    description: '详细描述 → 发生过程 → 原因分析 → 解决方案 → 影响范围 → 关联需求 → 反思总结。',
    category: 'review',
  },
  'annual-summary': {
    name: '个人年工作总结',
    badge: '年度总结 · MVP',
    description: '重点业务进展 · 个人成长进步 · 不足与改进计划，结构化年度复盘。',
    category: 'review',
  },
  'weekly-summary': {
    name: '个人周工作总结',
    badge: '周总结 · MVP',
    description: '本周关键执行 · 卡点与应对 · 下周优先事项，侧重执行复盘。',
    category: 'review',
  },
  'monthly-summary': {
    name: '个人月工作总结',
    badge: '月总结 · MVP',
    description: '目标完成情况 · 关键进展与贡献 · 差距与下月计划，侧重目标进展。',
    category: 'review',
  },
  'quarterly-summary': {
    name: '个人季工作总结',
    badge: '季总结 · MVP',
    description: '阶段性成果 · 能力与方法沉淀 · 下季度方向，侧重阶段性成果。',
    category: 'review',
  },
  'deep-review': {
    name: '深度复盘关键成果',
    badge: '深度复盘 · MVP',
    description: '整体评价 → 亮点/问题共识 → 坚持/放弃/新任务 → 过程资产沉淀。',
    category: 'review',
  },
  'pm-retro-value': {
    name: '项目管理复盘挖掘价值',
    badge: '复盘挖掘 · MVP',
    description: 'Before 不挖 vs After 认真挖：把过程资产沉淀为方法、清单与 SOP。',
    category: 'review',
  },
  'roi-tradeoff': {
    name: '综合决策ROI权衡',
    badge: 'ROI权衡 · MVP',
    description: '关键收益 × 关键成本双栏权衡，结构化梳理综合决策的 ROI。',
    category: 'method',
  },
  'roi-decision': {
    name: 'ROI决策评估',
    badge: 'ROI决策 · MVP',
    description: '维度 × 收益/成本动态矩阵，叠加机会成本、时间窗口与最终结论，评估决策 ROI。',
    category: 'method',
  },
  'time-matrix': {
    name: '时间管理矩阵',
    badge: '时间矩阵 · MVP',
    description: '重要 × 紧急四象限（艾森豪威尔矩阵），按 A/B/C/D 分类梳理待办与精力分配。',
    category: 'method',
  },
  'work-state-zones': {
    name: '人生红点工作状态区间',
    badge: '工作状态 · MVP',
    description: '自治 × 舒适区四象限：幸福做事 / 无限进步 / 低头做事 / 自我怀疑，梳理红点工作状态。',
    category: 'method',
  },
  'pm-sensitivity-6d': {
    name: '项目管理6维敏感度模型',
    badge: '6维敏感度 · MVP',
    description: '预算/老板/风险/协作/人力/时间六维雷达，拖拽评分评估项目敏感度，并记录备注。',
    category: 'org',
  },
  'pm-competency': {
    name: '项目管理竞争力测评',
    badge: '竞争力测评 · MVP',
    description: '意识 × 定方案 × 拆计划 × 管执行 × 做复盘五维雷达，0–100 拖拽评分测评项目管理竞争力。',
    category: 'org',
  },
  'scientific-meeting-10p': {
    name: '科学开会十大原则',
    badge: '十大原则 · MVP',
    description: '民主 × 落实 × 激发 × 点燃 × 投入 × 高效 × 学习 × 责任 × 务实 × 良性十瓣花，0–100 评分刻画科学开会原则践行度。',
    category: 'org',
  },
  'product-features-5d': {
    name: '产品内容5维特征',
    badge: '5维特征 · MVP',
    description: '开放性 × 投入性 × 易错性 × 迭代性 × 创新性五维雷达，0–100 拖拽评分刻画产品内容特征。',
    category: 'growth',
  },
  'manju-teardown-5d': {
    name: '漫剧五维拆解',
    badge: '漫剧拆解 · MVP',
    description: '角色 × 分镜 × 图文视频 × 配音音效 × 剪辑包装五维雷达；新建即加载各维不同结构的拆解模板与爆款示例，0–100 拖拽评分。',
    category: 'growth',
  },
  'pm-solution-triangle': {
    name: '项目管理方案评估三角形',
    badge: '方案评估 · MVP',
    description: '投入产出比ROI × 机会成本 × 机会窗口三角雷达，0–100 拖拽评分评估项目管理方案，并记录备注。',
    category: 'org',
  },
  'online-offline-comm': {
    name: '线上线下沟通',
    badge: '线上线下 · MVP',
    description: '线上/线下 × 异步/同步四象限，梳理文档、看板、消息、当面与封闭研发等沟通方式。',
    category: 'org',
  },
  'unit-model-quadrant': {
    name: '单元模型象限',
    badge: '单元模型 · MVP',
    description: '单元模型成立与否 × 公司账成立与否四象限，区分健康模型、总部成本过高、放弃调整与不存在区间。',
    category: 'growth',
  },
  'growth-assumptions': {
    name: '增长假设清单',
    badge: '增长假设 · MVP',
    description: '关键假设 → 提出者/时间 → 负责人 → 验证结果，表格化跟踪增长假设。',
    category: 'growth',
  },
  'business-formula': {
    name: '业务公式',
    badge: '业务公式 · MVP',
    description: '深度解构业务逻辑，发现增长杠杆',
    category: 'growth',
  },
  'abc-model': {
    name: '业务公式ABC模型',
    badge: '业务公式 · ABC',
    description:
      'A 目标 × B 参数 × C 逻辑关系三顶点，把业务目标拆成可计算的公式。',
    category: 'growth',
  },
  'business-formula-patterns': {
    name: '业务公式十大经典范式',
    badge: '业务公式 · 范式',
    description: '收入、竞争、运营三类共十种经典业务公式，可改参数并实时试算。',
    category: 'growth',
  },
  'cultivation-mountain': {
    name: '业务公式修炼爬山',
    badge: '业务公式 · 修炼',
    description: 'L1–L6 六级能力进阶，自评当前层级并规划下一步修炼动作。',
    category: 'growth',
  },
  'hacker-five-steps': {
    name: '调用黑客五部曲',
    badge: '调研 · 五部曲',
    description:
      '五步把外部情报变成自己的判断：定目标 → 缩范围 → 列清单 → 拿情报 → 正确归因。',
    category: 'industry',
  },
  'three-ring-basics': {
    name: '苦练基本功三环分析法',
    badge: '基本功 · 三环',
    description:
      '足够务实 × 足够可练 × 足够价值三环交叠，六边形六条判据对照三处反面区，圈出关键基本功。',
    category: 'method',
  },
  'leadership-triangle': {
    name: '领导核心价值驱动三角',
    badge: '领导力 · 三角',
    description:
      'A⇄B 心甘情愿 → 领导力 / 高水平影响力 → 5 层金字塔难题，右侧挑战现状与稳定运营，左下管理、右下权力。',
    category: 'org',
  },
  'context-six-elements': {
    name: '上下文六要素',
    badge: '上下文 · 六要素',
    description:
      '富文本画布：任务目标 / AI的角色 / 我的角色 / 关键信息 / 行为规则 / 交付格式，六段开箱即用，随写随存。',
    category: 'method',
  },
  'project-gantt': {
    name: '项目甘特图',
    badge: '项目 · 甘特',
    description: '工作分解树、前置与后置、里程碑、比较基准和关键路径。按依赖排程，日周月缩放。',
    category: 'org',
  },
  'raci-matrix': {
    name: 'RACI 责任矩阵',
    badge: '项目 · RACI',
    description: '工作按树缩进。点格子循环 R 执行、A 负责、C 顾问、I 知情，四种颜色分开。',
    category: 'org',
  },
  'daily-kanban': {
    name: '每日看板',
    badge: '日常 · 看板',
    description: '待办、进行中、受阻、完成四色列铺满页面，卡片跟着列的颜色走。',
    category: 'org',
  },
  'business-model-canvas': {
    name: '商业模式画布',
    badge: '商业 · 九宫',
    description: '九格铺满页面，每格用和五步法一样的富文本。价值主张居中，成本和收入垫底。',
    category: 'growth',
  },
  'cash-flow': {
    name: '现金流量',
    badge: '财务 · 现金流',
    description: '经营、投资、筹资三块铺满页面。流入为正、流出为负，净额随正负变色。',
    category: 'growth',
  },
  swot: {
    name: 'SWOT 分析',
    badge: '战略 · SWOT',
    description: '优势、劣势、机会、威胁四格铺满页面。先写事实，再决定要做什么。',
    category: 'industry',
  },
  'lean-canvas': {
    name: '精益画布',
    badge: '商业 · 精益',
    description: '问题、客户、独特价值、指标、渠道、成本和收入。用来检验还没被证实的想法。',
    category: 'growth',
  },
  'value-proposition': {
    name: '价值主张画布',
    badge: '客户 · 价值',
    description: '左边价值图，右边客户要完成的事、痛点和收益。两边对上才算契合。',
    category: 'growth',
  },
  okr: {
    name: 'OKR',
    badge: '目标 · OKR',
    description: '一个目标配几条可衡量的关键结果。拖动进度，目标完成度自动取平均。',
    category: 'org',
  },
  'stakeholder-map': {
    name: '干系人地图',
    badge: '项目 · 干系人',
    description: '按权力和利益分成四格：重点管理、保持满意、随时告知、监督即可。',
    category: 'org',
  },
  pdca: {
    name: 'PDCA',
    badge: '日常 · PDCA',
    description: '计划、执行、检查、处理四步铺满页面。用来把一件事转起来。',
    category: 'org',
  },
  'five-forces': {
    name: '波特五力',
    badge: '商业 · 五力',
    description: '行业竞争居中，四周是新进入者、供应商、买方和替代品。用来看利润会从哪里漏走。',
    category: 'industry',
  },
  'income-statement': {
    name: '利润表',
    badge: '财务 · 利润',
    description: '收入减去成本是毛利，再减去费用是营业利润。和现金流量放在一起看赚不赚钱。',
    category: 'growth',
  },
  pestle: {
    name: 'PESTLE',
    badge: '环境 · PESTLE',
    description: '政治、经济、社会、技术、法律、环境六股外部力量。先看天气，再谈竞争。',
    category: 'industry',
  },
  ansoff: {
    name: '安索夫矩阵',
    badge: '增长 · 安索夫',
    description: '现有或新产品，进入现有或新市场。四条增长路，风险从左上到右下递增。',
    category: 'growth',
  },
  'empathy-map': {
    name: '同理心地图',
    badge: '用户 · 同理心',
    description: '说、想、做、感受，加上痛点和收益。先写一个具体的人。',
    category: 'growth',
  },
  'marketing-mix': {
    name: '营销 4P',
    badge: '营销 · 4P',
    description: '产品、价格、渠道、推广。四项决定要对着同一群客户。',
    category: 'growth',
  },
  bcg: {
    name: 'BCG 矩阵',
    badge: '组合 · BCG',
    description: '按市场增长和份额把业务分成明星、问题、现金牛和瘦狗，决定钱往哪放。',
    category: 'growth',
  },
  'balanced-scorecard': {
    name: '平衡计分卡',
    badge: '战略 · 计分卡',
    description: '财务、客户、内部流程、学习成长四列。不只看赚钱，也看怎么赚到。',
    category: 'method',
  },
  errc: {
    name: '蓝海 ERRC',
    badge: '战略 · ERRC',
    description: '剔除、减少、增加、创造。用来离开同行都在比的那几项。',
    category: 'growth',
  },
  aarr: {
    name: '海盗指标 AARRR',
    badge: '增长 · AARRR',
    description: '获取、激活、留存、推荐、收入。找出用户在哪一段漏掉。',
    category: 'growth',
  },
  'value-chain': {
    name: '价值链',
    badge: '运营 · 价值链',
    description: '上面是支持活动，下面是进料、生产、出货、营销和服务。看成本和优势落在哪一段。',
    category: 'industry',
  },
  'seven-s': {
    name: '麦肯锡 7S',
    badge: '组织 · 7S',
    description: '战略、结构、系统、共同价值观、风格、人员、技能。看这七项是否互相配合。',
    category: 'org',
  },
  rice: {
    name: 'RICE 排序',
    badge: '优先级 · RICE',
    description: '覆盖人数 × 影响 × 信心 ÷ 工作量。分数高的排在前面。',
    category: 'method',
  },
  'break-even': {
    name: '盈亏平衡',
    badge: '财务 · 盈亏',
    description: '单价减单位变动成本，再去除固定成本。算出要卖多少才不亏。',
    category: 'growth',
  },
  'customer-journey': {
    name: '客户旅程',
    badge: '用户 · 旅程',
    description: '认知、考虑、购买、使用、忠诚。每段写接触点、痛点和机会。',
    category: 'growth',
  },
  kano: {
    name: '卡诺模型',
    badge: '产品 · 卡诺',
    description: '必备、期望、兴奋、无差异。先保住必备，再挑能让人惊喜的。',
    category: 'growth',
  },
  moscow: {
    name: 'MoSCoW',
    badge: '优先级 · MoSCoW',
    description: '必须有、应该有、可以有、这次不做。用来给这一期划边界。',
    category: 'method',
  },
  'impact-effort': {
    name: '影响–努力矩阵',
    badge: '优先级 · 矩阵',
    description: '影响高、努力低的立刻做。影响高、努力大的排进计划。',
    category: 'method',
  },
  vrio: {
    name: 'VRIO',
    badge: '战略 · 资源',
    description: '有价值、稀缺、难模仿、有组织。四项都过，才是持续优势。',
    category: 'method',
  },
  'golden-circle': {
    name: '黄金圈',
    badge: '战略 · 黄金圈',
    description: '先写为什么，再用怎么做证明，最后才是做什么。',
    category: 'method',
  },
  soar: {
    name: 'SOAR',
    badge: '战略 · SOAR',
    description: '优势、机会、愿景、成果。从已经做得好的地方往前看。',
    category: 'method',
  },
  'playing-to-win': {
    name: '制胜选择',
    badge: '战略 · 选择',
    description: '制胜愿景、在哪竞争、如何取胜、所需能力、管理体系。五个选择要连得上。',
    category: 'method',
  },
  'ten-check': {
    name: '十格自检',
    badge: '自检 · 十格',
    description: '逐格写事实。出现不合格信号，这一格先不过。',
    category: 'fde',
  },
  'scene-three-high': {
    name: '选场景三高',
    badge: '选场景 · 三高',
    description: '高频、高价值、高边际成本。多个业务叠在雷达上，三项都到 70 分才进下一步。',
    category: 'fde',
  },
  'ai-boundary': {
    name: '业务别用 AI 的情况',
    badge: '边界 · 别用 AI',
    description: '单点因果、错了不可逆、数据拿不到、踩合规红线。哪一项到了 70，这件事就不该交给 AI。',
    category: 'fde',
  },
  'fde-reliable-quadrant': {
    name: 'FDE 靠谱四维度',
    badge: 'FDE · 四维度',
    description: '架构拆解、工具与上下文、评测与可观测、生产可靠与人机协同。前两项看能不能做出来，后两项看能不能交付。',
    category: 'fde',
  },
  ...FDE_SHEET_META,
}

function createItemId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `item_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`
}

export const useDocumentStore = defineStore('document', () => {
  const current_data = ref<CanvasDocumentJSON | null>(null)
  const dirty = ref(false)
  const head_revision_id = ref<string | null>(null)
  const document_id = ref<string | null>(null)
  /**
   * 最近一次载入的文档类型与所属项目。
   *
   * 节点画布不是模板画布：模板视图渲染不了它，载入时只记住归属，
   * 由调用方跳到节点画布自己的视图。
   */
  const loaded_canvas_type = ref('')
  const loaded_project_id = ref<string | null>(null)
  /** 后端 save_version：每次保存/存版/恢复都会递增，保存时作为乐观锁提交。 */
  const save_version = ref(0)
  /**
   * 编辑序号：每次内容或元数据变化都 +1。
   *
   * 保存请求会记住发出时的序号，响应回来时只有序号没变才允许清 dirty。
   * 否则“请求飞行期间的新编辑”会被误判为已保存。
   */
  const editSeq = ref(0)
  /**
   * 文档代次：每次载入/新建/克隆另一篇文档就 +1。
   * 迟到的保存响应如果发现代次变了，必须丢弃，不能把旧文档的 id 写回新文档。
   */
  let docEpoch = 0
  /** Currently loaded template id (for localStorage / panel) */
  const activeTemplateId = ref<TemplateId | null>(null)
  const loading = ref(false)
  const saving = ref(false)
  /**
   * 正在等待落库的保存笔数（清单 v2 #84 在途合并）。
   *
   * 队列把同一文档的多次保存合并成「一笔在途 + 一笔尾巴」，
   * 所以不能用布尔量表达保存状态，必须计数。
   */
  let pendingSaveCount = 0
  /**
   * 本 store 的保存队列：文档 id → 队列。
   *
   * 队列实例挂在 store 上而不是全局注册表：多标签页 / 多 store 实例
   * 不能共用同一个发送函数，否则会把响应写进别的实例的状态。
   */
  const saveQueues = new Map<string, SaveQueue<SaveRequest>>()
  /**
   * 最近一次本地内容/元数据持久化失败原因。
   * 它与云端保存状态分开：云端成功不能掩盖 localStorage 配额或隐私模式失败。
   */
  const localContentPersistError = ref<string | null>(null)
  const localMetaPersistError = ref<string | null>(null)
  const localPersistError = computed(
    () => localContentPersistError.value || localMetaPersistError.value,
  )
  /**
   * 其他标签页已经保存、但当前编辑器尚未纳入的版本。
   * 不直接抬高 expectedSaveVersion，否则旧草稿可能拿着新版本号覆盖远程内容。
   */
  const remoteSaveNotice = ref<DocumentSaveNotice | null>(null)
  /** Local draft kept when a 409 replaces the editor with the server copy. */
  const conflict = ref<{ draft: CanvasDocumentJSON; savedAt?: string } | null>(null)
  /**
   * 当前载荷超过服务端上限（2MB），自动保存已被本地拦下。
   * 界面上要明确告诉用户「内容过大、没保存」，否则会以为已经存上去了。
   */
  const payloadTooLarge = ref(false)

  const unsubscribeRemoteSaves = documentTabs.subscribe((notice) => {
    if (notice.documentId !== document_id.value) return
    if (notice.saveVersion <= save_version.value) return
    // 只记录远程元数据，不在这里直接替换编辑区。若本地有未保存修改，
    // 下一次 save 会先走冲突草稿流程；没有修改时也不会用旧内容静默覆盖。
    remoteSaveNotice.value = notice
  })
  onScopeDispose(unsubscribeRemoteSaves)
  // store 销毁时释放保存队列：挂起的内容不再补发，等待中的调用方收到失败。
  onScopeDispose(() => {
    for (const queue of saveQueues.values()) queue.dispose()
    saveQueues.clear()
  })

  function rememberConflict(id: string, draft: CanvasDocumentJSON) {
    const savedAt = new Date().toISOString()
    conflict.value = { draft, savedAt }
    try {
      // 从 sessionStorage 单槽改为按「用户 + 文档」持久化：
      // 多篇文档冲突不会互相覆盖，关闭标签页后仍能恢复。
      localStorage.setItem(
        draftConflictKey(currentUserScope(), id),
        JSON.stringify({ id, draft, savedAt }),
      )
    } catch {
      /* private mode or quota */
    }
  }

  function discardConflict() {
    conflict.value = null
    const id = document_id.value
    try {
      if (id) localStorage.removeItem(draftConflictKey(currentUserScope(), id))
    } catch {
      /* ignore */
    }
  }

  function hydrateConflict(id: string) {
    try {
      const raw = localStorage.getItem(draftConflictKey(currentUserScope(), id))
      if (!raw) {
        conflict.value = null
        return
      }
      const parsed = JSON.parse(raw) as { id?: string; draft?: CanvasDocumentJSON; savedAt?: string }
      if (parsed.id === id && parsed.draft) conflict.value = { draft: parsed.draft, savedAt: parsed.savedAt }
      else conflict.value = null
    } catch {
      conflict.value = null
    }
  }
  /** 任务名称（文档 title，与画布模板 id 解耦） */
  const doc_title = ref('')
  /** 备注信息 */
  const doc_notes = ref('')
  const created_at = ref<string | null>(null)
  const updated_at = ref<string | null>(null)

  const title = computed(() => doc_title.value || current_data.value?.id || '')
  const hasDocument = computed(() => current_data.value !== null)
  const isDualTriangle = computed(() => isDualTriangleDoc(current_data.value))
  const isYModel = computed(() => isYModelDoc(current_data.value))
  const isDeliberatePractice = computed(() =>
    isDeliberatePracticeDoc(current_data.value),
  )
  const isDemandTriangle = computed(() =>
    isDemandTriangleDoc(current_data.value),
  )
  const isFiveStep = computed(() => isFiveStepDoc(current_data.value))
  const isFiveStepDivision = computed(() =>
    isFiveStepDivisionDoc(current_data.value),
  )
  const isFiveStepBasic = computed(() =>
    isFiveStepBasicDoc(current_data.value),
  )
  const isFiveStepAdvanced = computed(() =>
    isFiveStepAdvancedDoc(current_data.value),
  )
  const isFiveStepPro = computed(() =>
    isFiveStepProDoc(current_data.value),
  )
  const isFiveStepChallenge = computed(() =>
    isFiveStepChallengeDoc(current_data.value),
  )
  const isAiTradeoff = computed(() => isAiTradeoffDoc(current_data.value))
  const isProductContent = computed(() =>
    isProductContentDoc(current_data.value),
  )
  const isOscar = computed(() => isOscarDoc(current_data.value))
  const isIndustryAnalysis = computed(() =>
    isIndustryAnalysisDoc(current_data.value),
  )
  const isKeyResistance = computed(() =>
    isKeyResistanceDoc(current_data.value),
  )
  const isConversionTradeoff = computed(() =>
    isConversionTradeoffDoc(current_data.value),
  )
  const isIndustryForecast = computed(() =>
    isIndustryForecastDoc(current_data.value),
  )
  const isScientificMeeting = computed(() =>
    isScientificMeetingDoc(current_data.value),
  )
  const isIncidentReview = computed(() =>
    isIncidentReviewDoc(current_data.value),
  )
  const isAnnualSummary = computed(() =>
    isAnnualSummaryDoc(current_data.value),
  )
  const isPeriodSummary = computed(() =>
    isPeriodSummaryDoc(current_data.value),
  )
  const isDeepReview = computed(() => isDeepReviewDoc(current_data.value))
  const isQuadrant = computed(() => isQuadrantDoc(current_data.value))

  function asQuadrant(): QuadrantDocumentJSON | null {
    return isQuadrantDoc(current_data.value) ? current_data.value : null
  }

  function asBlockDoc(): BlockCanvasDocumentJSON | null {
    return isBlockCanvasDoc(current_data.value) ? current_data.value : null
  }

  function findQuadrantIndex(position: QuadrantPosition): number {
    const doc = asQuadrant()
    if (!doc) return -1
    return doc.quadrants.findIndex((q) => q.position === position)
  }

  function findBlockIndex(blockId: DualTriangleBlockId | string): number {
    const doc = asBlockDoc()
    if (!doc) return -1
    return doc.blocks.findIndex((b) => b.id === blockId)
  }

  function asKeyResistance(): KeyResistanceDocumentJSON | null {
    return isKeyResistanceDoc(current_data.value) ? current_data.value : null
  }

  function asConversionTradeoff(): ConversionTradeoffDocumentJSON | null {
    return isConversionTradeoffDoc(current_data.value)
      ? current_data.value
      : null
  }

  function asScientificMeeting(): ScientificMeetingDocumentJSON | null {
    return isScientificMeetingDoc(current_data.value) ? current_data.value : null
  }

  function asIncidentReview(): IncidentReviewDocumentJSON | null {
    return isIncidentReviewDoc(current_data.value) ? current_data.value : null
  }

  const KR_CELLS: KeyResistanceCellKey[] = ['resistance', 'eliminate', 'notes']

  function parseKeyResistanceCellId(
    blockId: string,
  ): { rowId: string; cell: KeyResistanceCellKey } | null {
    const idx = blockId.lastIndexOf(':')
    if (idx <= 0) return null
    const rowId = blockId.slice(0, idx)
    const cell = blockId.slice(idx + 1) as KeyResistanceCellKey
    if (!KR_CELLS.includes(cell)) return null
    return { rowId, cell }
  }

  function findKeyResistanceCell(
    blockId: string,
  ): { row: KeyResistanceRow; cell: KeyResistanceCellKey } | null {
    const doc = asKeyResistance()
    if (!doc) return null
    const parsed = parseKeyResistanceCellId(blockId)
    if (!parsed) return null
    const row = doc.rows.find((r) => r.id === parsed.rowId)
    if (!row) return null
    return { row, cell: parsed.cell }
  }

  function createRowId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `row_${crypto.randomUUID()}`
    }
    return `row_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`
  }

  function emptyKeyResistanceRow(): KeyResistanceRow {
    const mk = (): QuadrantItem[] => [
      {
        id: createItemId(),
        text: '',
        style: { color: '#3c4043', fontSize: 13, fontWeight: '500' },
      },
    ]
    return {
      id: createRowId(),
      resistance: mk(),
      eliminate: mk(),
      notes: mk(),
    }
  }

  function updateKeyResistanceRateLabel(label: string): boolean {
    const doc = asKeyResistance()
    if (!doc) return false
    doc.rateLabel = label
    markDirty()
    return true
  }

  function addKeyResistanceRow(): KeyResistanceRow | null {
    const doc = asKeyResistance()
    if (!doc) return null
    const row = emptyKeyResistanceRow()
    doc.rows = [...doc.rows, row]
    markDirty()
    return row
  }

  function removeKeyResistanceRow(rowId: string): boolean {
    const doc = asKeyResistance()
    if (!doc) return false
    if (doc.rows.length <= 1) return false
    const before = doc.rows.length
    doc.rows = doc.rows.filter((r) => r.id !== rowId)
    if (doc.rows.length === before) return false
    markDirty()
    return true
  }


  const GA_CELLS: GrowthAssumptionsCellKey[] = [
    'assumption',
    'proposer',
    'proposedAt',
    'owner',
    'result',
  ]

  function asGrowthAssumptions(): GrowthAssumptionsDocumentJSON | null {
    return isGrowthAssumptionsDoc(current_data.value)
      ? current_data.value
      : null
  }

  function parseGrowthAssumptionsCellId(
    blockId: string,
  ): { rowId: string; cell: GrowthAssumptionsCellKey } | null {
    const idx = blockId.lastIndexOf(':')
    if (idx <= 0) return null
    const rowId = blockId.slice(0, idx)
    const cell = blockId.slice(idx + 1) as GrowthAssumptionsCellKey
    if (!GA_CELLS.includes(cell)) return null
    return { rowId, cell }
  }

  function findGrowthAssumptionsCell(
    blockId: string,
  ): { row: GrowthAssumptionsRow; cell: GrowthAssumptionsCellKey } | null {
    const doc = asGrowthAssumptions()
    if (!doc) return null
    const parsed = parseGrowthAssumptionsCellId(blockId)
    if (!parsed) return null
    const row = doc.rows.find((r) => r.id === parsed.rowId)
    if (!row) return null
    return { row, cell: parsed.cell }
  }

  function emptyGrowthAssumptionsRow(): GrowthAssumptionsRow {
    const mk = (): QuadrantItem[] => [
      {
        id: createItemId(),
        text: '',
        style: { color: '#3c4043', fontSize: 13, fontWeight: '500' },
      },
    ]
    return {
      id: createRowId(),
      assumption: mk(),
      proposer: mk(),
      proposedAt: mk(),
      owner: mk(),
      result: mk(),
    }
  }

  function addGrowthAssumptionsRow(): GrowthAssumptionsRow | null {
    const doc = asGrowthAssumptions()
    if (!doc) return null
    const row = emptyGrowthAssumptionsRow()
    doc.rows = [...doc.rows, row]
    markDirty()
    return row
  }

  function removeGrowthAssumptionsRow(rowId: string): boolean {
    const doc = asGrowthAssumptions()
    if (!doc) return false
    if (doc.rows.length <= 1) return false
    const before = doc.rows.length
    doc.rows = doc.rows.filter((r) => r.id !== rowId)
    if (doc.rows.length === before) return false
    markDirty()
    return true
  }

  const CT_CELLS: ConversionTradeoffCellKey[] = [
    'drive',
    'resistance',
    'touchpoint',
  ]

  function parseConversionTradeoffCellId(
    blockId: string,
  ): { rowId: string; cell: ConversionTradeoffCellKey } | null {
    const idx = blockId.lastIndexOf(':')
    if (idx <= 0) return null
    const rowId = blockId.slice(0, idx)
    const cell = blockId.slice(idx + 1) as ConversionTradeoffCellKey
    if (!CT_CELLS.includes(cell)) return null
    return { rowId, cell }
  }

  function findConversionTradeoffCell(
    blockId: string,
  ): { row: ConversionTradeoffRow; cell: ConversionTradeoffCellKey } | null {
    const doc = asConversionTradeoff()
    if (!doc) return null
    const parsed = parseConversionTradeoffCellId(blockId)
    if (!parsed) return null
    const row = doc.rows.find((r) => r.id === parsed.rowId)
    if (!row) return null
    return { row, cell: parsed.cell }
  }

  function emptyConversionTradeoffRow(
    priorityLabel = '新优先级',
  ): ConversionTradeoffRow {
    const mk = (): QuadrantItem[] => [
      {
        id: createItemId(),
        text: '',
        style: { color: '#3c4043', fontSize: 13, fontWeight: '500' },
      },
    ]
    return {
      id: createRowId(),
      priorityLabel,
      drive: mk(),
      resistance: mk(),
      touchpoint: mk(),
    }
  }

  function updateConversionTradeoffPriorityLabel(
    rowId: string,
    label: string,
  ): boolean {
    const doc = asConversionTradeoff()
    if (!doc) return false
    const row = doc.rows.find((r) => r.id === rowId)
    if (!row) return false
    row.priorityLabel = label
    markDirty()
    return true
  }

  function addConversionTradeoffRow(): ConversionTradeoffRow | null {
    const doc = asConversionTradeoff()
    if (!doc) return null
    const row = emptyConversionTradeoffRow()
    doc.rows = [...doc.rows, row]
    markDirty()
    return row
  }

  function removeConversionTradeoffRow(rowId: string): boolean {
    const doc = asConversionTradeoff()
    if (!doc) return false
    if (doc.rows.length <= 1) return false
    const before = doc.rows.length
    doc.rows = doc.rows.filter((r) => r.id !== rowId)
    if (doc.rows.length === before) return false
    markDirty()
    return true
  }


  const RD_FIXED_BLOCKS: RoiDecisionFixedBlockId[] = [
    'opportunityCost',
    'timeWindow',
    'conclusion',
  ]

  const RD_FIXED_TITLE: Record<RoiDecisionFixedBlockId, string> = {
    opportunityCost: '机会成本',
    timeWindow: '时间窗口',
    conclusion: '最终结论',
  }

  function asRoiDecision(): RoiDecisionDocumentJSON | null {
    return isRoiDecisionDoc(current_data.value) ? current_data.value : null
  }

  function emptyRoiDecisionCellItems() {
    return [
      {
        id: createItemId(),
        text: '',
        style: { color: '#202124', fontSize: 14, fontWeight: '500' as const },
      },
    ]
  }

  function makeRoiDecisionRow(dimension = '新维度'): RoiDecisionRow {
    const id = createRowId()
    return {
      id,
      dimension,
      benefitBlockId: `${id}:benefit`,
      costBlockId: `${id}:cost`,
    }
  }

  function upsertRoiDecisionBlock(
    byId: Map<string, { id: string; title: string; items: QuadrantItem[] }>,
    id: string,
    title: string,
  ) {
    const existing = byId.get(id)
    if (existing) return existing
    return {
      id,
      title,
      items: emptyRoiDecisionCellItems(),
    }
  }

  /** 确保 ROI 决策评估：每行收益/成本块 + 机会成本/时间窗口/最终结论 */
  function ensureRoiDecisionBlocks(): boolean {
    const d = asRoiDecision()
    if (!d) return false
    if (!Array.isArray(d.rows)) d.rows = []
    if (!Array.isArray(d.blocks)) d.blocks = []
    if (d.rows.length === 0) {
      d.rows = [
        makeRoiDecisionRow('基础ROI'),
        makeRoiDecisionRow('长期视角'),
        makeRoiDecisionRow('公司视角'),
      ]
    }

    const byId = new Map(d.blocks.map((b) => [b.id, b]))
    const next: typeof d.blocks = []
    const keep = new Set<string>()

    for (const row of d.rows) {
      if (!row.benefitBlockId) row.benefitBlockId = `${row.id}:benefit`
      if (!row.costBlockId) row.costBlockId = `${row.id}:cost`
      keep.add(row.benefitBlockId)
      keep.add(row.costBlockId)
      next.push(upsertRoiDecisionBlock(byId, row.benefitBlockId, '收益项'))
      next.push(upsertRoiDecisionBlock(byId, row.costBlockId, '成本项'))
    }

    for (const id of RD_FIXED_BLOCKS) {
      keep.add(id)
      next.push(upsertRoiDecisionBlock(byId, id, RD_FIXED_TITLE[id]))
    }

    const same =
      d.blocks.length === next.length &&
      d.blocks.every((b, i) => b.id === next[i].id && b === next[i])
    if (!same) {
      d.blocks = next
      markDirty()
      return true
    }
    return false
  }

  function updateRoiDecisionDimension(rowId: string, dimension: string): boolean {
    const doc = asRoiDecision()
    if (!doc) return false
    const row = doc.rows.find((r) => r.id === rowId)
    if (!row) return false
    row.dimension = dimension
    markDirty()
    return true
  }

  function addRoiDecisionRow(dimension = '新维度'): RoiDecisionRow | null {
    const doc = asRoiDecision()
    if (!doc) return null
    const row = makeRoiDecisionRow(dimension)
    doc.rows = [...doc.rows, row]
    // seed blocks immediately
    if (!Array.isArray(doc.blocks)) doc.blocks = []
    doc.blocks = [
      ...doc.blocks,
      {
        id: row.benefitBlockId,
        title: '收益项',
        items: emptyRoiDecisionCellItems(),
      },
      {
        id: row.costBlockId,
        title: '成本项',
        items: emptyRoiDecisionCellItems(),
      },
    ]
    markDirty()
    return row
  }

  function removeRoiDecisionRow(rowId: string): boolean {
    const doc = asRoiDecision()
    if (!doc) return false
    if (doc.rows.length <= 1) return false
    const row = doc.rows.find((r) => r.id === rowId)
    if (!row) return false
    doc.rows = doc.rows.filter((r) => r.id !== rowId)
    const drop = new Set([row.benefitBlockId, row.costBlockId])
    doc.blocks = doc.blocks.filter((b) => !drop.has(b.id))
    markDirty()
    return true
  }

  function updateRoiDecisionDecision(decision: string): boolean {
    const doc = asRoiDecision()
    if (!doc) return false
    doc.decision = decision
    markDirty()
    return true
  }

  function updateRoiDecisionChoice(choice: RoiDecisionChoice): boolean {
    const doc = asRoiDecision()
    if (!doc) return false
    doc.choice = doc.choice === choice ? '' : choice
    markDirty()
    return true
  }

  function updateRoiDecisionVerdict(rowId: string, verdict: RoiDecisionVerdict): boolean {
    const doc = asRoiDecision()
    if (!doc) return false
    const row = doc.rows.find((r) => r.id === rowId)
    if (!row) return false
    row.verdict = row.verdict === verdict ? '' : verdict
    markDirty()
    return true
  }



  function parseIncidentReviewTimelineCellId(
    blockId: string,
  ): { rowId: string; cell: 'behavior' } | null {
    const idx = blockId.lastIndexOf(':')
    if (idx <= 0) return null
    const rowId = blockId.slice(0, idx)
    const cell = blockId.slice(idx + 1)
    if (cell !== 'behavior') return null
    return { rowId, cell: 'behavior' }
  }

  function findIncidentReviewTimelineCell(
    blockId: string,
  ): { row: IncidentReviewTimelineRow; cell: 'behavior' } | null {
    const doc = asIncidentReview()
    if (!doc) return null
    const parsed = parseIncidentReviewTimelineCellId(blockId)
    if (!parsed) return null
    const row = doc.timelineRows.find((r) => r.id === parsed.rowId)
    if (!row) return null
    return { row, cell: parsed.cell }
  }

  function emptyIncidentReviewTimelineRow(
    time = '',
  ): IncidentReviewTimelineRow {
    return {
      id: createRowId(),
      time,
      behavior: [
        {
          id: createItemId(),
          text: '',
          style: { color: '#3c4043', fontSize: 13, fontWeight: '500' },
        },
      ],
    }
  }

  function updateIncidentReviewTimelineTime(
    rowId: string,
    time: string,
  ): boolean {
    const doc = asIncidentReview()
    if (!doc) return false
    const row = doc.timelineRows.find((r) => r.id === rowId)
    if (!row) return false
    row.time = time
    markDirty()
    return true
  }

  function addIncidentReviewTimelineRow(): IncidentReviewTimelineRow | null {
    const doc = asIncidentReview()
    if (!doc) return null
    const row = emptyIncidentReviewTimelineRow()
    doc.timelineRows = [...doc.timelineRows, row]
    markDirty()
    return row
  }

  function removeIncidentReviewTimelineRow(rowId: string): boolean {
    const doc = asIncidentReview()
    if (!doc) return false
    if (doc.timelineRows.length <= 1) return false
    const before = doc.timelineRows.length
    doc.timelineRows = doc.timelineRows.filter((r) => r.id !== rowId)
    if (doc.timelineRows.length === before) return false
    markDirty()
    return true
  }

  function updateScientificMeetingMeta(
    patch: Partial<{ meetingType: string; organizer: string }>,
  ): boolean {
    const doc = asScientificMeeting()
    if (!doc) return false
    if (patch.meetingType !== undefined) doc.meetingType = patch.meetingType
    if (patch.organizer !== undefined) doc.organizer = patch.organizer
    markDirty()
    return true
  }

  function asDeepReview(): DeepReviewDocumentJSON | null {
    return isDeepReviewDoc(current_data.value) ? current_data.value : null
  }

  function updateDeepReviewMeta(
    patch: Partial<{ projectName: string; reviewTime: string }>,
  ): boolean {
    const doc = asDeepReview()
    if (!doc) return false
    if (patch.projectName !== undefined) doc.projectName = patch.projectName
    if (patch.reviewTime !== undefined) doc.reviewTime = patch.reviewTime
    markDirty()
    return true
  }

  function loadFromTemplate(templateId: TemplateId | string = 'dual-triangle') {
    const id = resolveTemplateId(templateId)
    if (!id) return
    // 模板切换也意味着编辑上下文切换，旧文档的保存响应和待确认 id 不能沿用。
    docEpoch += 1
    remoteSaveNotice.value = null
    activeTemplateId.value = id
    let local = loadLocal(id)
    const meta = loadLocalMeta(id)
    if (local) {
      const normalized = normalizeLoadedDoc(local, id)
      current_data.value = normalized
      if ((local as { type?: string }).type !== (normalized as { type?: string }).type) {
        persistLocal(id)
      }
      dirty.value = false
      head_revision_id.value = null
      document_id.value = meta?.documentId || null
      if (meta) {
        applyMeta(meta)
      } else {
        clearMeta()
        doc_title.value = TEMPLATE_META[id]?.name || ''
      }
      return
    }
    const template = TEMPLATES[id]
    current_data.value = normalizeLoadedDoc(
      cloneDoc(template) as CanvasDocumentJSON,
      id,
    )
    dirty.value = false
    head_revision_id.value = null
    document_id.value = null
    clearMeta()
    if (meta) {
      applyMeta(meta)
    } else {
      doc_title.value = TEMPLATE_META[id]?.name || ''
    }
  }

  /** Force reload bare template (ignore localStorage) */
  function resetToTemplate(templateId?: TemplateId | string) {
    const id: TemplateId =
      (templateId && isTemplateId(templateId) && templateId) ||
      activeTemplateId.value ||
      'dual-triangle'
    docEpoch += 1
    remoteSaveNotice.value = null
    activeTemplateId.value = id
    const template = TEMPLATES[id]
    current_data.value = normalizeLoadedDoc(
      cloneDoc(template) as CanvasDocumentJSON,
      id,
    )
    dirty.value = false
    head_revision_id.value = null
    document_id.value = null
    clearMeta()
    doc_title.value = TEMPLATE_META[id]?.name || ''
  }

  /**
   * A draft saved as y_model can still be an ROI decision if the rows survived.
   * Put the type back before Y-model normalization adds the fork blocks.
   */
  function reclaimRoiDecision(
    doc: CanvasDocumentJSON,
    templateId?: TemplateId | string | null,
  ): CanvasDocumentJSON {
    const raw = doc as CanvasDocumentJSON & { type?: string; id?: string; rows?: unknown }
    const addressed =
      templateId === 'roi-decision' ||
      raw.type === 'roi_decision' ||
      raw.id === 'canvas_roi_decision'
    if (!addressed || raw.type === 'roi_decision') return doc
    if (!Array.isArray(raw.rows) || raw.rows.length === 0) return doc
    return { ...doc, type: 'roi_decision' } as CanvasDocumentJSON
  }

  /** 加载后温和升级已知模板结构（Y 模型 + attachmentsByPanelId） */
  function normalizeLoadedDoc(
    doc: CanvasDocumentJSON,
    templateId?: TemplateId | string | null,
  ): CanvasDocumentJSON {
    const tid = templateId !== undefined ? templateId : activeTemplateId.value
    let next: CanvasDocumentJSON = reclaimRoiDecision(doc, tid)
    next = coerceYModelDoc(next, tid)
    if (tid === 'roi-decision' && isYModelDoc(next)) {
      next = cloneTemplate('roi-decision')
    } else if (isYModelDoc(next)) {
      next = normalizeYModelDoc(next)
    }
    if (isFiveStepProDoc(next)) {
      next = normalizeFiveStepProDoc(next)
    }
    if (isFiveStepFamilyDoc(next)) {
      next = applyFiveStepChrome(next)
    }
    if (isSwotDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isLeanCanvasDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isValuePropositionDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isStakeholderDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isPdcaDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isFiveForcesDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isPestleDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isAnsoffDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isEmpathyDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isMarketingMixDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isBcgDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isScorecardDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isErrcDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isAarrDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isValueChainDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isSevenSDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isJourneyDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isKanoDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isMoscowDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isImpactEffortDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isVrioDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isGoldenCircleDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isSoarDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isPlayingToWinDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    if (isBusinessModelCanvasDoc(next)) next = { ...next, blocks: migratePlainTextBlocks(next.blocks) }
    // 旧版把「依次回答」存在 step.answer 里，新版改成内容块，迁移一次避免丢答案。
    if (isHackerFiveStepsDoc(next)) {
      const byId = new Map(next.blocks.map((b) => [b.id, b]))
      for (const step of next.steps) {
        let block = byId.get(step.blockId)
        if (!block) {
          block = { id: step.blockId, title: `第 ${step.index} 步 · ${step.work}`, items: [] }
          next.blocks.push(block)
          byId.set(block.id, block)
        }
        const legacy = step.answer?.trim()
        if (block && legacy && !block.items.length) {
          block.items = [{ id: `${block.id}_legacy`, text: legacy }]
        }
      }
    }
    if (isSceneThreeHighDoc(next) && isLegacySceneSeed(next.businesses)) {
      const seed = sceneThreeHighTemplate as SceneThreeHighDocumentJSON
      next = { ...next, businesses: cloneDoc(seed.businesses), passScore: seed.passScore, verdict: seed.verdict }
    }
    if (isSceneThreeHighDoc(next)) {
      next = upgradeSceneScoresToHundred(next)
    }
    if (isFdeSheetDoc(next) && next.id === 'canvas_fde_scenario') {
      const seed = FDE_SHEET_TEMPLATES['fde-scenario']
      const byId = new Map(next.blocks.map((block) => [block.id, block]))
      next = {
        ...next,
        lede: seed.lede,
        blocks: seed.blocks.map((templateBlock) => {
          const existing = byId.get(templateBlock.id)
          if (!existing || existing.kind !== templateBlock.kind) return cloneDoc(templateBlock)
          return { ...existing, title: templateBlock.title, hint: templateBlock.hint }
        }),
      }
    }
    if (
      isDualTriangleDoc(next) &&
      (tid === 'dual-triangle-human-ai' ||
        next.id === 'canvas_dual_triangle_human_ai')
    ) {
      next = normalizeHumanAiDualTriangleDoc(next)
    }
    // FDE 四象限的英文水印长短不齐（ARCH/CTXT/EVALUATION…），加载时统一成词首 4 个字母。
    if (isQuadrantDoc(next) && next.id === 'canvas_fde_reliable') {
      next = normalizeFdeReliableWatermarks(next)
    }
    if (!next.attachmentsByPanelId) {
      next = { ...next, attachmentsByPanelId: {} }
    }
    return {
      ...next,
      theme: normalizeCanvasTheme(next.theme),
    }
  }

  function normalizeFdeReliableWatermarks(
    doc: QuadrantDocumentJSON,
  ): QuadrantDocumentJSON {
    const letters: Record<string, string> = {
      A: 'ARCH',
      C: 'CONT',
      E: 'EVAL',
      R: 'RELI',
    }
    let changed = false
    const quadrants = doc.quadrants.map((cell) => {
      const want = letters[cell.watermark?.letter?.toUpperCase()]
      if (!want || cell.watermark?.text === want) return cell
      changed = true
      return { ...cell, watermark: { ...cell.watermark, text: want } }
    })
    return changed ? { ...doc, quadrants } : doc
  }

  /** 温和升级进阶版：旧 upper 合并块 → 每提示独立 RTE */
  function normalizeFiveStepProDoc(
    doc: FiveStepProDocumentJSON,
  ): FiveStepProDocumentJSON {
    const template = fiveStepProTemplate as FiveStepProDocumentJSON
    const byId = new Map<string, (typeof doc.blocks)[number]>(
      (Array.isArray(doc.blocks) ? doc.blocks : []).map((b) => [b.id, b]),
    )
    const requiredIds = template.blocks.map((b) => b.id)
    const missing = requiredIds.some((id) => !byId.has(id))
    const hasLegacy = [
      'demand_upper',
      'solution_upper',
      'business_upper',
      'growth_upper',
    ].some((id) => byId.has(id))

    const colSame =
      Array.isArray(doc.columns) &&
      doc.columns.length === template.columns.length &&
      doc.columns.every((c, i) => {
        const tc = template.columns[i]
        return (
          c.id === tc.id &&
          Array.isArray(c.sections) &&
          c.sections.length === tc.sections.length &&
          c.sections.every(
            (s, j) =>
              s.blockId === tc.sections[j].blockId &&
              s.label === tc.sections[j].label &&
              s.tone === tc.sections[j].tone,
          )
        )
      })

    if (!missing && !hasLegacy && colSame) return doc

    const nextBlocks = template.blocks.map((tb) => {
      const existing = byId.get(tb.id)
      if (existing) {
        return {
          id: tb.id,
          title: existing.title || tb.title,
          keyword: existing.keyword != null ? existing.keyword : tb.keyword,
          items: Array.isArray(existing.items) ? existing.items : [],
        }
      }
      return {
        id: tb.id,
        title: tb.title,
        keyword: tb.keyword,
        items: [] as typeof tb.items,
      }
    })

    return {
      ...doc,
      footer: doc.footer ?? template.footer,
      columns: template.columns.map((c) => ({
        id: c.id,
        header: c.header,
        footerLabel: c.footerLabel,
        sections: c.sections.map((s) => ({
          blockId: s.blockId,
          label: s.label,
          tone: s.tone,
        })),
      })),
      blocks: nextBlocks,
    }
  }

  function fiveStepFamilyTemplate(
    doc: FiveStepFamilyDocumentJSON,
  ): FiveStepFamilyDocumentJSON {
    switch (doc.type) {
      case 'five_step':
        return fiveStepTemplate as FiveStepDocumentJSON
      case 'five_step_division':
        return fiveStepDivisionTemplate as FiveStepDivisionDocumentJSON
      case 'five_step_basic':
        return fiveStepBasicTemplate as FiveStepBasicDocumentJSON
      case 'five_step_advanced':
        return fiveStepAdvancedTemplate as FiveStepAdvancedDocumentJSON
      case 'five_step_pro':
        return fiveStepProTemplate as FiveStepProDocumentJSON
      case 'five_step_challenge':
        return fiveStepChallengeTemplate as FiveStepChallengeDocumentJSON
    }
  }

  /**
   * 旧五步法文档没有主题词和页脚时，用模板补上。
   * 用户已经写过的 keyword / footer 保留。仍写在 current_data 里。
   */
  function applyFiveStepChrome(
    doc: FiveStepFamilyDocumentJSON,
  ): FiveStepFamilyDocumentJSON {
    const template = fiveStepFamilyTemplate(doc)
    const templateKeywords = new Map(
      template.blocks.map((block) => [block.id, block.keyword]),
    )
    let changed = false
    const blocks = doc.blocks.map((block) => {
      const fallback = templateKeywords.get(block.id)
      if (block.keyword != null || !fallback) return block
      changed = true
      return { ...block, keyword: fallback }
    })
    const hasFooter =
      !!doc.footer?.lead?.trim() &&
      !!doc.footer.reminders?.some((line) => line.trim())
    if (!changed && (hasFooter || !template.footer)) return doc
    return {
      ...doc,
      blocks: (changed ? blocks : doc.blocks) as typeof doc.blocks,
      footer: hasFooter ? doc.footer : template.footer,
    } as FiveStepFamilyDocumentJSON
  }

  function ensureAttachmentsMap(): AttachmentsByPanelId | null {
    const doc = current_data.value
    if (!doc) return null
    if (!doc.attachmentsByPanelId) {
      doc.attachmentsByPanelId = {}
    }
    return doc.attachmentsByPanelId
  }

  function setPanelToolbarOrder(panelId: string, order: readonly string[]) {
    const doc = current_data.value
    if (!doc || !panelId) return
    const prev = JSON.stringify(doc.toolbarGroupOrderByPanelId ?? null)
    const next = writeToolbarGroupOrder(doc.toolbarGroupOrderByPanelId, panelId, order)
    if (next) doc.toolbarGroupOrderByPanelId = next
    else delete doc.toolbarGroupOrderByPanelId
    if (JSON.stringify(doc.toolbarGroupOrderByPanelId ?? null) !== prev) markDirty()
  }

  function getPanelPageSize(panelId: string) {
    return readPageSize(current_data.value?.pageSizeByPanelId, panelId)
  }

  function setPanelPageSize(panelId: string, size: string) {
    const doc = current_data.value
    if (!doc || !panelId) return
    const next = writePageSizeMap(doc.pageSizeByPanelId, panelId, normalizePageSize(size))
    const prev = JSON.stringify(doc.pageSizeByPanelId ?? null)
    if (next) doc.pageSizeByPanelId = next
    else delete doc.pageSizeByPanelId
    if (JSON.stringify(doc.pageSizeByPanelId ?? null) !== prev) markDirty()
  }

  function setPanelPageMargin(panelId: string, margin: PageMargin, pageIsPaper: boolean) {
    const doc = current_data.value
    if (!doc || !panelId) return
    const normalized = normalizePageMargin(margin)
    if (!normalized) return
    const prev = JSON.stringify(doc.pageMarginByPanelId ?? null)
    const next = writePageMargin(doc.pageMarginByPanelId, panelId, normalized, pageIsPaper)
    if (next) doc.pageMarginByPanelId = next
    else delete doc.pageMarginByPanelId
    if (JSON.stringify(doc.pageMarginByPanelId ?? null) !== prev) markDirty()
  }

  function getPanelHeadingAutoNum(panelId: string): boolean {
    return readHeadingAutoNum(current_data.value?.headingAutoNumByPanelId, panelId)
  }

  function setPanelHeadingAutoNum(panelId: string, on: boolean) {
    const doc = current_data.value
    if (!doc || !panelId) return
    const prev = JSON.stringify(doc.headingAutoNumByPanelId ?? null)
    const next = writeHeadingAutoNum(doc.headingAutoNumByPanelId, panelId, on)
    if (next) doc.headingAutoNumByPanelId = next
    else delete doc.headingAutoNumByPanelId
    if (JSON.stringify(doc.headingAutoNumByPanelId ?? null) !== prev) markDirty()
  }

  function setPanelPageChrome(panelId: string, chrome: StoredPageChrome) {
    const doc = current_data.value
    if (!doc || !panelId) return
    const normalized = normalizePageChrome(chrome)
    const prev = JSON.stringify(doc.pageChromeByPanelId ?? null)
    const next = writePageChrome(doc.pageChromeByPanelId, panelId, normalized)
    if (next) doc.pageChromeByPanelId = next
    else delete doc.pageChromeByPanelId
    if (JSON.stringify(doc.pageChromeByPanelId ?? null) !== prev) markDirty()
  }

  function setPanelRevisions(panelId: string, revisions: PanelRevision[]) {
    const doc = current_data.value
    if (!doc || !panelId) return
    const prev = JSON.stringify(doc.editorRevisionsByPanelId ?? null)
    const next = writeRevisions(doc.editorRevisionsByPanelId, panelId, revisions)
    if (next) doc.editorRevisionsByPanelId = next
    else delete doc.editorRevisionsByPanelId
    if (JSON.stringify(doc.editorRevisionsByPanelId ?? null) !== prev) markDirty()
  }

  function setPanelMentionPermission(panelId: string, permission: DirectoryPermission | null) {
    const doc = current_data.value
    if (!doc || !panelId) return
    const prev = JSON.stringify(doc.mentionPermissionByPanelId ?? null)
    const next = writeMentionPermission(doc.mentionPermissionByPanelId, panelId, permission)
    if (next) doc.mentionPermissionByPanelId = next
    else delete doc.mentionPermissionByPanelId
    if (JSON.stringify(doc.mentionPermissionByPanelId ?? null) !== prev) markDirty()
  }

  function getPanelMentionPermission(panelId: string): DirectoryPermission | null {
    return readMentionPermission(current_data.value?.mentionPermissionByPanelId, panelId)
  }

  function setPanelWatermark(panelId: string, mark: PanelWatermark) {
    const doc = current_data.value
    if (!doc || !panelId) return
    const prev = JSON.stringify(doc.watermarkByPanelId ?? null)
    const next = writeWatermark(doc.watermarkByPanelId, panelId, normalizeWatermark(mark))
    if (next) doc.watermarkByPanelId = next
    else delete doc.watermarkByPanelId
    if (JSON.stringify(doc.watermarkByPanelId ?? null) !== prev) markDirty()
  }

  function setPanelOutboundPolicy(panelId: string, policy: OutboundPolicy) {
    const doc = current_data.value
    if (!doc || !panelId) return
    const prev = JSON.stringify(doc.outboundPolicyByPanelId ?? null)
    const next = writeOutboundPolicy(doc.outboundPolicyByPanelId, panelId, normalizeOutboundPolicy(policy))
    if (next) doc.outboundPolicyByPanelId = next
    else delete doc.outboundPolicyByPanelId
    if (JSON.stringify(doc.outboundPolicyByPanelId ?? null) !== prev) markDirty()
  }

  function setPanelAuditLog(panelId: string, events: readonly AuditEvent[]) {
    const doc = current_data.value
    if (!doc || !panelId) return
    const prev = JSON.stringify(doc.auditLogByPanelId ?? null)
    const next = writeAuditLog(doc.auditLogByPanelId, panelId, events)
    if (next) doc.auditLogByPanelId = next
    else delete doc.auditLogByPanelId
    if (JSON.stringify(doc.auditLogByPanelId ?? null) !== prev) markDirty()
  }

  /** 写入某个面板某个分组的按钮显隐与顺序。传 null 恢复默认。 */
  function setPanelToolbarGroupButtons(
    panelId: string,
    groupId: string,
    config: ToolbarGroupButtonConfig | null,
  ) {
    const doc = current_data.value
    if (!doc || !panelId || !groupId) return
    const prev = JSON.stringify(doc.toolbarGroupButtonsByPanelId ?? null)
    // 先把旧分组 id 的配置迁移到新分组，避免旧配置残留把已恢复显示的按钮再次隐藏
    const base = migrateToolbarGroupButtons(doc.toolbarGroupButtonsByPanelId)
    const next = writeToolbarGroupButtons(base, panelId, groupId, config)
    if (next) doc.toolbarGroupButtonsByPanelId = next
    else delete doc.toolbarGroupButtonsByPanelId
    if (JSON.stringify(doc.toolbarGroupButtonsByPanelId ?? null) !== prev) markDirty()
  }

  function setPanelCommentThreads(panelId: string, threads: CommentThread[]) {
    const doc = current_data.value
    if (!doc || !panelId) return
    const prev = JSON.stringify(doc.commentThreadsByPanelId ?? null)
    const next = writeCommentThreads(doc.commentThreadsByPanelId, panelId, threads)
    if (next) doc.commentThreadsByPanelId = next
    else delete doc.commentThreadsByPanelId
    if (JSON.stringify(doc.commentThreadsByPanelId ?? null) !== prev) markDirty()
  }

  function getPanelAttachments(panelId: string): PanelAttachment[] {
    const map = current_data.value?.attachmentsByPanelId
    if (!map) return []
    return map[panelId] ?? []
  }

  function addPanelAttachment(
    panelId: string,
    partial: Omit<PanelAttachment, 'id' | 'createdAt'> & {
      id?: string
      createdAt?: number
    },
  ): PanelAttachment | null {
    const map = ensureAttachmentsMap()
    if (!map) return null
    const att: PanelAttachment = {
      id: partial.id ?? createItemId(),
      name: partial.name,
      kind: partial.kind,
      ...(partial.mimeType ? { mimeType: partial.mimeType } : {}),
      ...(partial.size != null ? { size: partial.size } : {}),
      ...(partial.url ? { url: partial.url } : {}),
      ...(partial.dataUrl ? { dataUrl: partial.dataUrl } : {}),
      createdAt: partial.createdAt ?? Date.now(),
    }
    const prev = map[panelId] ?? []
    map[panelId] = [...prev, att]
    markDirty()
    return att
  }

  function removePanelAttachment(panelId: string, id: string): boolean {
    const map = ensureAttachmentsMap()
    if (!map) return false
    const prev = map[panelId]
    if (!prev) return false
    const next = prev.filter((a) => a.id !== id)
    if (next.length === prev.length) return false
    if (next.length === 0) {
      delete map[panelId]
    } else {
      map[panelId] = next
    }
    markDirty()
    return true
  }

  type LocalDocMeta = {
    title: string
    notes: string
    createdAt: string
    updatedAt: string
    documentId?: string | null
  }

  /** 当前内容应该落到哪个草稿分区：已建档按文档，未建档按模板。 */
  function activeCacheId(templateId?: string | null): string {
    return draftCacheId(
      templateId || activeTemplateId.value || current_data.value?.id || null,
      document_id.value,
    )
  }

  function localMetaKey(templateId?: string | null): string {
    return draftMetaKey(currentUserScope(), activeCacheId(templateId))
  }

  function legacyMetaKey(templateId?: string | null): string {
    const id =
      templateId ||
      activeTemplateId.value ||
      current_data.value?.id ||
      'unknown'
    return `metamatrix:doc-meta:${id}`
  }

  /** 清掉未建档的模板级草稿，避免建云档后旧草稿又被当成“最新本地内容”。 */
  function clearTemplateDraft(templateId?: string | null): void {
    const scope = currentUserScope()
    const key = draftContentKey(scope, draftCacheId(templateId || activeTemplateId.value, null))
    const meta = draftMetaKey(scope, draftCacheId(templateId || activeTemplateId.value, null))
    try {
      localStorage.removeItem(key)
      localStorage.removeItem(meta)
    } catch {
      /* ignore */
    }
  }

  function applyMeta(meta: {
    title?: string | null
    notes?: string | null
    createdAt?: string | null
    updatedAt?: string | null
  }) {
    if (meta.title != null) doc_title.value = meta.title
    if (meta.notes != null) doc_notes.value = meta.notes
    if (meta.createdAt !== undefined) created_at.value = meta.createdAt
    if (meta.updatedAt !== undefined) updated_at.value = meta.updatedAt
  }

  function clearMeta() {
    doc_title.value = ''
    doc_notes.value = ''
    created_at.value = null
    updated_at.value = null
  }

  /** 把浏览器存储异常转成用户能理解、且不会泄漏草稿内容的提示。 */
  function localPersistFailure(target: '内容' | '元数据', error: unknown): string {
    const name =
      typeof DOMException !== 'undefined' && error instanceof DOMException
        ? error.name
        : ''
    const quota = name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED'
    return quota
      ? `本地${target}保存失败：浏览器存储空间不足。云端状态不受影响，但关闭页面前请先导出或释放空间后重试。`
      : `本地${target}保存失败：浏览器拒绝了存储写入。云端状态不受影响，请检查隐私设置并重试。`
  }

  function persistLocalMeta(templateId?: string | null): boolean {
    try {
      const now = new Date().toISOString()
      if (!created_at.value) created_at.value = now
      updated_at.value = now
      const meta: LocalDocMeta = {
        title: doc_title.value,
        notes: doc_notes.value,
        createdAt: created_at.value,
        updatedAt: updated_at.value,
        documentId: document_id.value,
      }
      localStorage.setItem(localMetaKey(templateId), JSON.stringify(meta))
      localMetaPersistError.value = null
      return true
    } catch (error) {
      localMetaPersistError.value = localPersistFailure('元数据', error)
      console.warn('[documentStore.persistLocalMeta] failed')
      return false
    }
  }

  function loadLocalMeta(templateId?: string | null): LocalDocMeta | null {
    try {
      let raw = localStorage.getItem(localMetaKey(templateId))
      if (!raw && legacyDraftsUsable()) {
        raw = localStorage.getItem(legacyMetaKey(templateId))
      }
      if (!raw) return null
      return JSON.parse(raw) as LocalDocMeta
    } catch {
      console.warn('[documentStore.loadLocalMeta] failed')
      return null
    }
  }

  function setDocTitle(v: string) {
    doc_title.value = v
    markDirty()
  }

  function setDocNotes(v: string) {
    doc_notes.value = v
    markDirty()
  }

  function localStorageKey(templateId?: string | null): string {
    return draftContentKey(currentUserScope(), activeCacheId(templateId))
  }

  function legacyContentKey(templateId?: string | null): string {
    const id =
      templateId ||
      activeTemplateId.value ||
      current_data.value?.id ||
      'unknown'
    return `metamatrix:doc:${id}`
  }

  function persistLocal(templateId?: string | null): boolean {
    if (!current_data.value) {
      localContentPersistError.value = '本地内容保存失败：当前没有可写入的画布内容。'
      return false
    }

    let contentSaved = false
    try {
      const key = localStorageKey(templateId)
      // 快照序列化也放在 try 内：循环引用等序列化异常和配额异常一样不能静默吞掉。
      localStorage.setItem(key, JSON.stringify(current_data.value))
      localContentPersistError.value = null
      contentSaved = true
    } catch (error) {
      localContentPersistError.value = localPersistFailure('内容', error)
      console.warn('[documentStore.persistLocal] failed')
    }

    // 即使内容写入失败也继续尝试元数据，避免一个失败掩盖另一个失败；
    // 内容和元数据分别记录错误，后续单独写元数据成功也不会误清内容错误。
    const metaSaved = persistLocalMeta(templateId)
    return contentSaved && metaSaved
  }

  function loadLocal(templateId?: string | null): CanvasDocumentJSON | null {
    try {
      let raw = localStorage.getItem(localStorageKey(templateId))
      if (!raw && legacyDraftsUsable()) {
        raw = localStorage.getItem(legacyContentKey(templateId))
      }
      if (!raw) return null
      return JSON.parse(raw) as CanvasDocumentJSON
    } catch {
      console.warn('[documentStore.loadLocal] failed')
      return null
    }
  }

  /** Download current_data as JSON file (Excalidraw-style export) */
  function exportJson(): boolean {
    if (!current_data.value) return false
    const name =
      (activeTemplateId.value || current_data.value.id || 'metamatrix').replace(
        /\s+/g,
        '_',
      )
    const blob = new Blob([JSON.stringify(current_data.value, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${name}.json`
    a.click()
    URL.revokeObjectURL(url)
    return true
  }

  /** Load document from API by id */
  async function load(id: string): Promise<void> {
    loading.value = true
    try {
      const doc = await documentsApi.getDocument(id)
      loaded_canvas_type.value = doc.canvasType
      loaded_project_id.value = doc.projectId ?? null
      if (doc.canvasType === NODE_GRAPH_TYPE) {
        // 节点画布由节点画布视图渲染。这里必须停手：
        // 继续往下走会把节点数据当成模板数据，塞进模板草稿里。
        return
      }
      const tid = doc.templateId && isTemplateId(doc.templateId) ? doc.templateId : null
      current_data.value = normalizeLoadedDoc(doc.currentData, tid)
      document_id.value = doc.id
      head_revision_id.value = doc.headRevisionId
      // 换了文档：递增代次，让迟到的旧保存响应自动作废。
      docEpoch += 1
      save_version.value = doc.saveVersion ?? 0
      if (
        remoteSaveNotice.value?.documentId === doc.id &&
        remoteSaveNotice.value.saveVersion <= save_version.value
      ) {
        // 云端响应已经覆盖或超过广播里的版本，预警不再需要显示。
        remoteSaveNotice.value = null
      }
      if (doc.templateId && isTemplateId(doc.templateId)) {
        activeTemplateId.value = doc.templateId
      }
      applyMeta({
        title: doc.title,
        notes: doc.notes ?? '',
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      })
      dirty.value = false
      persistLocal(activeTemplateId.value)
      // 这条模板级草稿已经被云端文档取代，留着会让下次启动误判有本地更新。
      clearTemplateDraft(activeTemplateId.value)
      hydrateConflict(doc.id)
      rememberRecentOpen({
        id: doc.id,
        title: doc.title || '未命名文档',
        templateId: doc.templateId || activeTemplateId.value || 'dual-triangle',
      })
    } finally {
      loading.value = false
    }
  }

  /** Create server document from current template data (or bare template). */
  async function createOnServer(opts?: {
    templateId?: TemplateId | string
    title?: string
    notes?: string
    data?: CanvasDocumentJSON
  }): Promise<string> {
    const tid: TemplateId =
      (opts?.templateId && isTemplateId(opts.templateId) && opts.templateId) ||
      activeTemplateId.value ||
      'dual-triangle'
    const data =
      opts?.data ??
      current_data.value ??
      (cloneDoc(TEMPLATES[tid]) as CanvasDocumentJSON)
    const title =
      (opts?.title != null ? opts.title : doc_title.value) ||
      TEMPLATE_META[tid]?.name ||
      (typeof data.id === 'string' ? data.id : 'Untitled')
    const notes = opts?.notes != null ? opts.notes : doc_notes.value
    const payload = normalizeLoadedDoc(cloneDoc(data) as CanvasDocumentJSON, tid)
    const canvasType =
      typeof (payload as { type?: string }).type === 'string'
        ? String((payload as { type?: string }).type)
        : tid
    saving.value = true
    try {
      const doc = await documentsApi.createDocument({
        title,
        notes,
        canvasType,
        templateId: tid,
        data: payload,
      })
      current_data.value = normalizeLoadedDoc(doc.currentData, tid)
      document_id.value = doc.id
      head_revision_id.value = doc.headRevisionId
      docEpoch += 1
      save_version.value = doc.saveVersion ?? 0
      activeTemplateId.value = tid
      applyMeta({
        title: doc.title,
        notes: doc.notes ?? '',
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      })
      dirty.value = false
      persistLocal(tid)
      clearTemplateDraft(tid)
      return doc.id
    } finally {
      // 队列里还有挂起的保存时不能把「保存中」提前关掉。
      if (pendingSaveCount === 0) saving.value = false
    }
  }

  /**
   * Clone the current server document.
   *
   * The server inserts a new kb_documents row (new UUID) whose current_data
   * is a deep copy of the source, including attachments / panel materials.
   * The clone is then loaded into the editor and its id returned.
   */
  async function cloneCurrent(opts?: {
    title?: string
    notes?: string
  }): Promise<string> {
    const id = document_id.value
    if (!id) throw new Error('当前画布尚未同步到云端，无法克隆')
    saving.value = true
    try {
      const doc = await documentsApi.cloneDocument(id, {
        ...(opts?.title != null ? { title: opts.title } : {}),
        ...(opts?.notes != null ? { notes: opts.notes } : {}),
      })
      const tid = doc.templateId && isTemplateId(doc.templateId) ? doc.templateId : null
      current_data.value = normalizeLoadedDoc(doc.currentData, tid)
      document_id.value = doc.id
      head_revision_id.value = doc.headRevisionId
      docEpoch += 1
      save_version.value = doc.saveVersion ?? 0
      if (tid) {
        activeTemplateId.value = tid
      }
      applyMeta({
        title: doc.title,
        notes: doc.notes ?? '',
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      })
      dirty.value = false
      persistLocal(activeTemplateId.value)
      clearTemplateDraft(activeTemplateId.value)
      return doc.id
    } finally {
      saving.value = false
    }
  }

  /** Ensure logged-in user has a server doc; create if needed. */
  async function ensureServerDocument(): Promise<string | null> {
    if (!getToken()) return null
    if (document_id.value) return document_id.value
    if (!current_data.value || !activeTemplateId.value) return null
    return createOnServer({ templateId: activeTemplateId.value })
  }

  /**
   * 结果未知的更新操作。网络超时/断网后，只要文档代次、编辑序号和锁版本没变，
   * 下一次保存就复用 operationId，让服务端把重试识别为同一次写入。
   */
  type PendingUpdateOperation = {
    operationId: string
    documentId: string
    epoch: number
    editSeq: number
    expectedSaveVersion?: number
    checkpoint: boolean
  }
  let pendingUpdateOperation: PendingUpdateOperation | null = null

  function newOperationId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
    return `save_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
  }

  function clearPendingOperation(operationId: string): void {
    if (pendingUpdateOperation?.operationId === operationId) pendingUpdateOperation = null
  }

  /** 409 与跨标签页预警共用同一套“保留草稿、载入云端”流程，避免行为分叉。 */
  async function handleSaveConflict(id: string): Promise<never> {
    // 冲突发生时保留响应当下的最新本地修改，包含请求飞行期间继续输入的内容。
    const draft = current_data.value ? cloneDoc(current_data.value) : null
    try {
      await load(id)
    } catch {
      throw new Error('保存冲突，但拉取云端版本失败。本地修改还在，请稍后重试。')
    }
    if (draft) rememberConflict(id, draft)
    throw new Error('内容已在其他地方更新，已载入云端版本。')
  }

  /**
   * 一次保存请求的描述。
   *
   * 队列里流转的是它而不是响应：在途合并后，真正发请求的时刻才决定
   * 乐观锁版本与幂等键，合并出来的那一笔才能拿到最新版本号。
   */
  type SaveRequest = {
    id: string
    title: string
    notes: string | undefined
    currentData: CanvasDocumentJSON
    checkpoint: boolean
    /** 调用方显式指定的 head 修订；不传就用当前值。 */
    expectedHeadRevisionId?: string | null
    seqAtStart: number
    epochAtStart: number
  }

  /** 冲突类错误不可重试：重试只会重复冲突。 */
  async function conflictFailure(id: string): Promise<NonRetryableSaveError> {
    try {
      await handleSaveConflict(id)
    } catch (err) {
      return new NonRetryableSaveError(err)
    }
    return new NonRetryableSaveError(new Error('内容已在其他地方更新，已载入云端版本。'))
  }

  /**
   * 幂等键：同一文档、同一代次、同一编辑序号、同一版本号时复用上一次的操作 id。
   * 网络结果未知时靠它让服务端把重试识别成同一次写入。
   */
  function resolveOperationId(
    request: SaveRequest,
    expectedSaveVersion: number | undefined,
  ): string {
    const reusable = pendingUpdateOperation
    const operationId =
      reusable &&
      reusable.documentId === request.id &&
      reusable.epoch === request.epochAtStart &&
      reusable.editSeq === request.seqAtStart &&
      reusable.expectedSaveVersion === expectedSaveVersion &&
      reusable.checkpoint === request.checkpoint
        ? reusable.operationId
        : newOperationId()
    pendingUpdateOperation = {
      operationId,
      documentId: request.id,
      epoch: request.epochAtStart,
      editSeq: request.seqAtStart,
      expectedSaveVersion,
      checkpoint: request.checkpoint,
    }
    return operationId
  }

  /**
   * 真正发一次写请求。同一时刻同一文档只会有一笔在途（由保存队列保证）。
   */
  async function performSave(request: SaveRequest): Promise<void> {
    const id = request.id
    const expected =
      request.expectedHeadRevisionId !== undefined
        ? request.expectedHeadRevisionId
        : head_revision_id.value
    const expectedSaveVersion = save_version.value || undefined
    const checkpoint = request.checkpoint
    const operationId = resolveOperationId(request, expectedSaveVersion)
    try {
      const doc = await documentTabs.withDocumentWriteLock(id, async () => {
        // 等锁期间切到别的文档时不再发送旧请求；返回 null 让外层按迟到结果丢弃。
        if (request.epochAtStart !== docEpoch) return null
        const remote = remoteSaveNotice.value
        if (
          remote &&
          remote.documentId === id &&
          remote.saveVersion > (expectedSaveVersion ?? 0)
        ) {
          // 已经明确知道另一标签页推进了版本，不必再拿旧草稿发一次必然冲突的 PUT。
          clearPendingOperation(operationId)
          throw await conflictFailure(id)
        }
        return documentsApi.updateDocument(id, {
          title: request.title || undefined,
          notes: request.notes,
          currentData: request.currentData,
          expectedHeadRevisionId: expected,
          expectedSaveVersion,
          checkpoint,
          operationId,
        })
      })
      // 迟到的响应：期间已经打开了别的文档，这次结果必须整体丢弃。
      if (!doc || request.epochAtStart !== docEpoch) return
      clearPendingOperation(operationId)
      document_id.value = doc.id
      head_revision_id.value = doc.headRevisionId
      save_version.value = doc.saveVersion ?? save_version.value
      applyMeta({
        title: doc.title,
        notes: doc.notes ?? '',
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      })
      if (
        remoteSaveNotice.value?.documentId === doc.id &&
        remoteSaveNotice.value.saveVersion <= save_version.value
      ) {
        remoteSaveNotice.value = null
      }
      if (editSeq.value === request.seqAtStart) {
        // 云端已成功，所以即使本地缓存再次失败也可清 dirty；
        // localPersistError 会独立保留并提示，不会被这次成功掩盖。
        dirty.value = false
        persistLocal(activeTemplateId.value)
      } else {
        // 请求飞行期间用户继续编辑了。内容还没进云端，
        // 必须保持 dirty 并把最新版本重新写进本地草稿。
        dirty.value = true
        persistLocal(activeTemplateId.value)
      }
      documentTabs.publishSaved(doc.id, save_version.value, doc.updatedAt)
    } catch (e) {
      if (e instanceof ApiError) {
        // 收到明确 HTTP 响应后结束这次幂等意图；只有网络结果未知才保留待确认 id。
        clearPendingOperation(operationId)
      }
      if (e instanceof ApiError && e.status === 409) {
        throw await conflictFailure(id)
      }
      if (e instanceof ApiError && e.status === 404) {
        // 记住的文档已经不在当前账号名下（换号、归属调整、旧种子数据）：
        // 丢掉旧 id，按当前内容新建一份属于自己的副本，别把 404 直接甩给用户。
        document_id.value = null
        head_revision_id.value = null
        save_version.value = 0
        await createOnServer({
          templateId: activeTemplateId.value || undefined,
          title: request.title,
          notes: request.notes,
        })
        return
      }
      throw e
    }
  }

  /** 取（必要时建）某篇文档的保存队列：同一文档共用一个队列。 */
  function queueFor(docId: string): SaveQueue<SaveRequest> {
    const existing = saveQueues.get(docId)
    if (existing) return existing
    const queue = createIsolatedSaveQueue<SaveRequest>({
      key: docId,
      // 幂等键复用由 store 自己控制（pendingUpdateOperation），队列不重复重试。
      send: performSave,
      retry: 0,
    })
    saveQueues.set(docId, queue)
    return queue
  }

  /** Save current_data to API (falls back to localStorage when logged out). */
  async function save(opts?: {
    expected_head_revision_id?: string | null
    checkpoint?: boolean
    title?: string
    notes?: string
  }): Promise<void> {
    if (!current_data.value) return
    if (opts?.title != null) doc_title.value = opts.title
    if (opts?.notes != null) doc_notes.value = opts.notes
    const localSaved = persistLocal(activeTemplateId.value)

    if (!getToken()) {
      // 游客模式没有云端副本，只有内容与元数据都写入成功才能宣称草稿已保存。
      // 失败时保留 dirty，并由 localPersistError 单独驱动可见告警和卸载提醒。
      if (localSaved) dirty.value = false
      return
    }

    const effectiveTitle = (opts?.title != null ? opts.title : doc_title.value).trim()
    const effectiveNotes = opts?.notes != null ? opts.notes : doc_notes.value
    // 云端请求使用固定快照，不能把仍在响应式变化的 current_data 引用交给自动重试。
    const dataAtStart = cloneDoc(current_data.value)
    // 正文体积不再阻止自动保存。超过网关上限时由 updateDocument 走分片。
    payloadTooLarge.value = false
    // 记下请求发出时的编辑序号和文档代次：
    // 响应回来时如果用户又改了内容，或者已经切到另一篇文档，就不能清 dirty。
    const seqAtStart = editSeq.value
    const epochAtStart = docEpoch

    let id = document_id.value
    if (!id) {
      if (!effectiveTitle) {
        throw new Error('请先填写任务名称后再创建云端文档')
      }
      saving.value = true
      try {
        await createOnServer({
          templateId: activeTemplateId.value || undefined,
          title: effectiveTitle,
          notes: effectiveNotes,
        })
      } finally {
        if (pendingSaveCount === 0) saving.value = false
      }
      return
    }

    const request: SaveRequest = {
      id,
      title: effectiveTitle,
      notes: effectiveNotes,
      currentData: dataAtStart,
      checkpoint: opts?.checkpoint ?? false,
      expectedHeadRevisionId: opts?.expected_head_revision_id,
      seqAtStart,
      epochAtStart,
    }

    // 在途合并（清单 v2 #84）：同一文档同一时刻最多一笔在途写；
    // 飞行期间的新内容挂在尾巴上，等上一笔回来后合并成一次发出。
    const queue = queueFor(id)
    pendingSaveCount += 1
    saving.value = true
    try {
      await queue.schedule(request)
    } finally {
      pendingSaveCount = Math.max(0, pendingSaveCount - 1)
      if (pendingSaveCount === 0 && !queue.isInFlight() && queue.pendingCount() === 0) {
        saving.value = false
      }
    }
  }

  /**
   * 离开页面前强制落盘：把队列里挂着的最新内容立刻发出去并等待落库。
   * 没有挂起内容时直接返回。
   */
  async function flushPendingSave(): Promise<void> {
    const id = document_id.value
    if (!id) return
    const queue = saveQueues.get(id)
    if (!queue) return
    await queue.flush()
  }

  async function checkpoint(label?: string): Promise<void> {
    if (!getToken()) {
      throw new Error('请先登录后再存版')
    }
    await ensureServerDocument()
    if (!document_id.value || !current_data.value) return
    // flush latest content first
    await save({ checkpoint: false })
    saving.value = true
    const seqAtStart = editSeq.value
    try {
      const res = await documentsApi.createRevision(document_id.value, {
        expectedHeadRevisionId: head_revision_id.value,
        expectedSaveVersion: save_version.value || undefined,
        label: label || 'manual-snapshot',
      })
      document_id.value = res.document.id
      head_revision_id.value = res.document.headRevisionId
      save_version.value = res.document.saveVersion ?? save_version.value
      if (editSeq.value === seqAtStart) dirty.value = false
      else persistLocal(activeTemplateId.value)
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && document_id.value) {
        await load(document_id.value)
        throw new Error('存版时云端已有更新，已重新载入最新版本。请再存一次。')
      }
      throw e
    } finally {
      saving.value = false
    }
  }

  async function restoreRevision(revisionId: string): Promise<void> {
    if (!document_id.value) throw new Error('尚未建档')
    saving.value = true
    try {
      const doc = await documentsApi.restoreDocument(document_id.value, {
        revisionId,
        expectedHeadRevisionId: head_revision_id.value,
        expectedSaveVersion: save_version.value || undefined,
      })
      await load(doc.id)
      dirty.value = false
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && document_id.value) {
        await load(document_id.value)
        throw new Error('恢复时云端已有更新，已重新载入最新版本。请再试一次。')
      }
      throw e
    } finally {
      saving.value = false
    }
  }

  async function restoreConflictDraft(): Promise<void> {
    const draft = conflict.value?.draft
    const id = document_id.value
    if (!draft || !id) {
      throw new Error('没有可恢复的本地修改')
    }
    current_data.value = cloneDoc(draft)
    markDirty()
    try {
      await save()
      discardConflict()
    } catch (e) {
      rememberConflict(id, draft)
      if (e instanceof ApiError && e.status === 409) {
        throw new Error('云端又更新了一次。你的修改还在，可以再试一次覆盖保存。')
      }
      if (e instanceof Error && /其他地方更新/.test(e.message)) {
        throw new Error('云端又更新了一次。你的修改还在，可以再试一次覆盖保存。')
      }
      throw e
    }
  }

  async function listMyDocuments(templateId?: string, limit?: number) {
    return documentsApi.listDocuments({
      ...(templateId ? { templateId } : {}),
      ...(limit != null ? { limit } : {}),
    })
  }

  function markDirty() {
    // 序号先 +1 再置 dirty：保存方靠它判断“响应回来时是否又有新编辑”。
    editSeq.value += 1
    dirty.value = true
  }

  function mutateCanvas(mutator: (doc: CanvasDocumentJSON) => void): boolean {
    const doc = current_data.value
    if (!doc) return false
    mutator(doc)
    markDirty()
    return true
  }

  /**
   * 画布外观（页面底色 / 强调色 / 字号档 / 间距档）。
   * 走 mutateCanvas：改完即置 dirty，保存管线照旧落库。
   */
  function setCanvasTheme(patch: Partial<CanvasTheme>): boolean {
    return mutateCanvas((doc) => {
      const theme = { ...(doc.theme || {}) } as CanvasTheme
      if (patch.page !== undefined) theme.paper = patch.page
      if (patch.paper !== undefined) theme.paper = patch.paper
      if (patch.frame !== undefined) theme.frame = patch.frame
      if (patch.hairline !== undefined) theme.hairline = patch.hairline
      if (patch.accent !== undefined) theme.accent = patch.accent
      if (patch.fontScale !== undefined) theme.fontScale = patch.fontScale
      if (patch.density !== undefined) theme.density = patch.density
      doc.theme = theme
    })
  }

  function setCurrentData(data: CanvasDocumentJSON) {
    current_data.value = normalizeLoadedDoc(data)
    // 与 markDirty 的其他入口保持一致：外部整篇替换也必须使旧保存快照失效。
    markDirty()
  }

  /**
   * 整篇替换当前编辑上下文（节点画布的「双击编辑」弹窗在用）。
   *
   * 与 load/loadFromTemplate 不同：不读后端、不读写本地草稿、不留加载痕迹，
   * 只是把调用方持有的文档快照挂进 store 供 CanvasViewport 编辑；
   * 调用方负责在关闭弹窗时用 restoreDocContext 把原状态换回来。
   * 换文档一律递增代次，弹窗期间飞行的旧保存响应会被自动作废。
   */
  function mountDocContext(ctx: {
    data: AnyCanvasDocumentJSON
    documentId: string | null
    templateId?: TemplateId | string | null
    title?: string
    headRevisionId?: string | null
    saveVersion?: number
  }) {
    docEpoch += 1
    remoteSaveNotice.value = null
    activeTemplateId.value = (ctx.templateId as TemplateId | null) || null
    current_data.value = normalizeLoadedDoc(ctx.data as CanvasDocumentJSON, ctx.templateId)
    document_id.value = ctx.documentId
    head_revision_id.value = ctx.headRevisionId ?? null
    save_version.value = ctx.saveVersion ?? 0
    if (ctx.title != null) doc_title.value = ctx.title
    editSeq.value = 0
    dirty.value = false
  }

  /**
   * 把 mountDocContext 之前的状态换回来（弹窗关闭时调用）。
   *
   * 快照由调用方在挂载前自行保存；这里只负责原样落回，
   * 不触发 normalize（快照里的 data 已经是挂载前的最终形态）、不写本地草稿。
   */
  function restoreDocContext(ctx: {
    data: AnyCanvasDocumentJSON | null
    documentId: string | null
    templateId: TemplateId | null
    title: string
    headRevisionId: string | null
    saveVersion: number
    editSeq: number
    dirty: boolean
  }) {
    docEpoch += 1
    remoteSaveNotice.value = null
    current_data.value = ctx.data as CanvasDocumentJSON | null
    document_id.value = ctx.documentId
    activeTemplateId.value = ctx.templateId
    doc_title.value = ctx.title
    head_revision_id.value = ctx.headRevisionId
    save_version.value = ctx.saveVersion
    editSeq.value = ctx.editSeq
    dirty.value = ctx.dirty
  }

  function addItem(
    position: QuadrantPosition,
    partial?: Partial<QuadrantItem>,
  ): QuadrantItem | null {
    const doc = asQuadrant()
    const idx = findQuadrantIndex(position)
    if (idx < 0 || !doc) return null

    const item: QuadrantItem = {
      id: partial?.id ?? createItemId(),
      text: partial?.text ?? '新条目',
      ...(partial?.style ? { style: { ...partial.style } } : {}),
    }

    const q = doc.quadrants[idx]
    q.items = [...q.items, item]
    markDirty()
    return item
  }

  function updateItem(
    position: QuadrantPosition,
    id: string,
    patch: { text?: string; style?: QuadrantItemStyle | null },
  ): boolean {
    const doc = asQuadrant()
    const idx = findQuadrantIndex(position)
    if (idx < 0 || !doc) return false

    const items = doc.quadrants[idx].items
    const itemIdx = items.findIndex((it) => it.id === id)
    if (itemIdx < 0) return false

    const item = items[itemIdx]
    const next: QuadrantItem = { ...item }
    if (patch.text !== undefined) {
      next.text = patch.text
    }
    if (patch.style === null) {
      delete next.style
    } else if (patch.style !== undefined) {
      next.style = { ...(item.style ?? {}), ...patch.style }
    }
    const nextItems = items.slice()
    nextItems[itemIdx] = next
    doc.quadrants[idx].items = nextItems

    markDirty()
    return true
  }

  function removeItem(position: QuadrantPosition, id: string): boolean {
    const doc = asQuadrant()
    const idx = findQuadrantIndex(position)
    if (idx < 0 || !doc) return false

    const items = doc.quadrants[idx].items
    const itemIdx = items.findIndex((it) => it.id === id)
    if (itemIdx < 0) return false

    items.splice(itemIdx, 1)
    markDirty()
    return true
  }

  /** 统一：双三角 / Y 模型方块条目增删改 */
  function addBlockItem(
    blockId: DualTriangleBlockId | string,
    partial?: Partial<QuadrantItem>,
  ): QuadrantItem | null {
    const kr = findKeyResistanceCell(blockId)
    if (kr) {
      const item: QuadrantItem = {
        id: partial?.id ?? createItemId(),
        text: partial?.text ?? '新条目',
        ...(partial?.style ? { style: { ...partial.style } } : {}),
      }
      kr.row[kr.cell] = [...kr.row[kr.cell], item]
      markDirty()
      return item
    }


    const ga = findGrowthAssumptionsCell(blockId)
    if (ga) {
      const item: QuadrantItem = {
        id: partial?.id ?? createItemId(),
        text: partial?.text ?? '新条目',
        ...(partial?.style ? { style: { ...partial.style } } : {}),
      }
      ga.row[ga.cell] = [...ga.row[ga.cell], item]
      markDirty()
      return item
    }

    const ct = findConversionTradeoffCell(blockId)
    if (ct) {
      const item: QuadrantItem = {
        id: partial?.id ?? createItemId(),
        text: partial?.text ?? '新条目',
        ...(partial?.style ? { style: { ...partial.style } } : {}),
      }
      ct.row[ct.cell] = [...ct.row[ct.cell], item]
      markDirty()
      return item
    }

    const ir = findIncidentReviewTimelineCell(blockId)
    if (ir) {
      const item: QuadrantItem = {
        id: partial?.id ?? createItemId(),
        text: partial?.text ?? '新条目',
        ...(partial?.style ? { style: { ...partial.style } } : {}),
      }
      ir.row.behavior = [...ir.row.behavior, item]
      markDirty()
      return item
    }

    const doc = asBlockDoc()
    const idx = findBlockIndex(blockId)
    if (idx < 0 || !doc) return null

    const item: QuadrantItem = {
      id: partial?.id ?? createItemId(),
      text: partial?.text ?? '新条目',
      ...(partial?.style ? { style: { ...partial.style } } : {}),
    }

    const block = doc.blocks[idx]
    block.items = [...block.items, item]
    markDirty()
    return item
  }

  /** 旧版纯文本按行拆成富文本条目，和五步法格子用同一套 items。 */
  function migratePlainTextBlocks<T extends { id: string; items?: QuadrantItem[]; text?: string }>(
    blocks: T[],
  ): Array<Omit<T, 'text'> & { items: QuadrantItem[] }> {
    return blocks.map((block) => {
      const items = Array.isArray(block.items) ? [...block.items] : []
      const legacy = typeof block.text === 'string' ? block.text.trim() : ''
      if (!items.length && legacy) {
        legacy.split(/\n+/).filter(Boolean).forEach((line, index) => {
          items.push({ id: `${block.id}_line_${index}`, text: line })
        })
      }
      const next = { ...block, items }
      delete next.text
      return next
    })
  }

  /**
   * 内容主题词，写在 block.keyword 上（current_data，不另建表）。
   * 人类-AI 双三角、五步法、商业模式画布、PESTLE / 安索夫 / 同理心 / 4P，以及 SWOT / 精益画布 / 价值主张画布共用。
   */
  function updateBlockKeyword(blockId: string, keyword: string): boolean {
    const doc = current_data.value
    if (
      !doc ||
      (!isDualTriangleDoc(doc) &&
        !isFiveStepFamilyDoc(doc) &&
        !isBusinessModelCanvasDoc(doc) &&
        !isSwotDoc(doc) &&
        !isLeanCanvasDoc(doc) &&
        !isValuePropositionDoc(doc) &&
        !isStakeholderDoc(doc) &&
        !isPdcaDoc(doc) &&
        !isFiveForcesDoc(doc) &&
        !isPestleDoc(doc) &&
        !isAnsoffDoc(doc) &&
        !isEmpathyDoc(doc) &&
        !isMarketingMixDoc(doc) &&
        !isBcgDoc(doc) &&
        !isScorecardDoc(doc) &&
        !isErrcDoc(doc) &&
        !isAarrDoc(doc) &&
        !isValueChainDoc(doc) &&
        !isSevenSDoc(doc) &&
        !isJourneyDoc(doc) &&
        !isKanoDoc(doc) &&
        !isMoscowDoc(doc) &&
        !isImpactEffortDoc(doc) &&
        !isVrioDoc(doc) &&
        !isGoldenCircleDoc(doc) &&
        !isSoarDoc(doc) &&
        !isPlayingToWinDoc(doc))
    ) {
      return false
    }
    const block = doc.blocks.find((b) => b.id === blockId)
    if (!block) return false
    const next = keyword.trim()
    if (block.keyword === next) return true
    block.keyword = next
    markDirty()
    return true
  }

  function updateBlockItem(
    blockId: DualTriangleBlockId | string,
    id: string,
    patch: { text?: string; style?: QuadrantItemStyle | null },
  ): boolean {
    const kr = findKeyResistanceCell(blockId)
    if (kr) {
      const items = kr.row[kr.cell]
      const itemIdx = items.findIndex((it) => it.id === id)
      if (itemIdx < 0) return false
      const item = items[itemIdx]
      const next: QuadrantItem = { ...item }
      if (patch.text !== undefined) {
        next.text = patch.text
      }
      if (patch.style === null) {
        delete next.style
      } else if (patch.style !== undefined) {
        next.style = { ...(item.style ?? {}), ...patch.style }
      }
      const nextItems = items.slice()
      nextItems[itemIdx] = next
      kr.row[kr.cell] = nextItems
      markDirty()
      return true
    }


    const ga = findGrowthAssumptionsCell(blockId)
    if (ga) {
      const items = ga.row[ga.cell]
      const itemIdx = items.findIndex((it) => it.id === id)
      if (itemIdx < 0) return false
      const item = items[itemIdx]
      const next: QuadrantItem = { ...item }
      if (patch.text !== undefined) {
        next.text = patch.text
      }
      if (patch.style === null) {
        delete next.style
      } else if (patch.style !== undefined) {
        next.style = { ...(item.style ?? {}), ...patch.style }
      }
      const nextItems = items.slice()
      nextItems[itemIdx] = next
      ga.row[ga.cell] = nextItems
      markDirty()
      return true
    }

    const ct = findConversionTradeoffCell(blockId)
    if (ct) {
      const items = ct.row[ct.cell]
      const itemIdx = items.findIndex((it) => it.id === id)
      if (itemIdx < 0) return false
      const item = items[itemIdx]
      const next: QuadrantItem = { ...item }
      if (patch.text !== undefined) {
        next.text = patch.text
      }
      if (patch.style === null) {
        delete next.style
      } else if (patch.style !== undefined) {
        next.style = { ...(item.style ?? {}), ...patch.style }
      }
      const nextItems = items.slice()
      nextItems[itemIdx] = next
      ct.row[ct.cell] = nextItems
      markDirty()
      return true
    }

    const ir = findIncidentReviewTimelineCell(blockId)
    if (ir) {
      const items = ir.row.behavior
      const itemIdx = items.findIndex((it) => it.id === id)
      if (itemIdx < 0) return false
      const item = items[itemIdx]
      const next: QuadrantItem = { ...item }
      if (patch.text !== undefined) {
        next.text = patch.text
      }
      if (patch.style === null) {
        delete next.style
      } else if (patch.style !== undefined) {
        next.style = { ...(item.style ?? {}), ...patch.style }
      }
      const nextItems = items.slice()
      nextItems[itemIdx] = next
      ir.row.behavior = nextItems
      markDirty()
      return true
    }

    const doc = asBlockDoc()
    const idx = findBlockIndex(blockId)
    if (idx < 0 || !doc) return false

    const items = doc.blocks[idx].items
    const itemIdx = items.findIndex((it) => it.id === id)
    if (itemIdx < 0) return false

    const item = items[itemIdx]
    const next: QuadrantItem = { ...item }
    if (patch.text !== undefined) {
      next.text = patch.text
    }
    if (patch.style === null) {
      delete next.style
    } else if (patch.style !== undefined) {
      next.style = { ...(item.style ?? {}), ...patch.style }
    }
    const nextItems = items.slice()
    nextItems[itemIdx] = next
    doc.blocks[idx].items = nextItems

    markDirty()
    return true
  }

  function removeBlockItem(
    blockId: DualTriangleBlockId | string,
    id: string,
  ): boolean {
    const kr = findKeyResistanceCell(blockId)
    if (kr) {
      const items = kr.row[kr.cell]
      const itemIdx = items.findIndex((it) => it.id === id)
      if (itemIdx < 0) return false
      const nextItems = items.slice()
      nextItems.splice(itemIdx, 1)
      kr.row[kr.cell] = nextItems
      markDirty()
      return true
    }


    const ga = findGrowthAssumptionsCell(blockId)
    if (ga) {
      const items = ga.row[ga.cell]
      const itemIdx = items.findIndex((it) => it.id === id)
      if (itemIdx < 0) return false
      ga.row[ga.cell] = items.filter((it) => it.id !== id)
      markDirty()
      return true
    }

    const ct = findConversionTradeoffCell(blockId)
    if (ct) {
      const items = ct.row[ct.cell]
      const itemIdx = items.findIndex((it) => it.id === id)
      if (itemIdx < 0) return false
      const nextItems = items.slice()
      nextItems.splice(itemIdx, 1)
      ct.row[ct.cell] = nextItems
      markDirty()
      return true
    }

    const ir = findIncidentReviewTimelineCell(blockId)
    if (ir) {
      const items = ir.row.behavior
      const itemIdx = items.findIndex((it) => it.id === id)
      if (itemIdx < 0) return false
      const nextItems = items.slice()
      nextItems.splice(itemIdx, 1)
      ir.row.behavior = nextItems
      markDirty()
      return true
    }

    const doc = asBlockDoc()
    const idx = findBlockIndex(blockId)
    if (idx < 0 || !doc) return false

    const items = doc.blocks[idx].items
    const itemIdx = items.findIndex((it) => it.id === id)
    if (itemIdx < 0) return false

    items.splice(itemIdx, 1)
    markDirty()
    return true
  }



  function asPmSensitivity6d(): PmSensitivity6dDocumentJSON | null {
    return isPmSensitivity6dDoc(current_data.value) ? current_data.value : null
  }

  function updatePmSensitivity6dScore(
    axis: PmSensitivity6dAxisId,
    value: number,
  ): boolean {
    const d = asPmSensitivity6d()
    if (!d) return false
    const raw = Number(value)
    if (!Number.isFinite(raw)) return false
    const v = Math.min(100, Math.max(0, Math.round(raw)))
    d.scores = { ...d.scores, [axis]: v }
    markDirty()
    return true
  }

  function updatePmSensitivity6dScores(
    patch: Partial<PmSensitivity6dScores>,
  ): boolean {
    const d = asPmSensitivity6d()
    if (!d) return false
    const next = { ...d.scores }
    for (const key of Object.keys(patch) as PmSensitivity6dAxisId[]) {
      const raw = patch[key]
      if (raw == null) continue
      const n = Number(raw)
      if (!Number.isFinite(n)) continue
      next[key] = Math.min(100, Math.max(0, Math.round(n)))
    }
    d.scores = next
    markDirty()
    return true
  }

  const PM_SENSITIVITY_6D_AXIS_ORDER: PmSensitivity6dAxisId[] = [
    'budget',
    'boss',
    'risk',
    'collaboration',
    'manpower',
    'time',
  ]

  const PM_SENSITIVITY_6D_DEFAULT_TITLE: Record<PmSensitivity6dAxisId, string> = {
    budget: '预算敏感',
    boss: '老板敏感',
    risk: '风险敏感',
    collaboration: '协作敏感',
    manpower: '人力敏感',
    time: '时间敏感',
  }

  /** 确保六轴各有一块 RTE；旧 1–4 分制一次性 ×25 迁到 0–100 */
  function ensurePmSensitivity6dBlocks(): boolean {
    const d = asPmSensitivity6d()
    if (!d) return false
    let changed = false

    if (!Array.isArray(d.blocks)) {
      d.blocks = []
      changed = true
    }
    if (!d.axes || typeof d.axes !== 'object') {
      d.axes = {} as PmSensitivity6dDocumentJSON['axes']
      changed = true
    }
    if (!d.scores || typeof d.scores !== 'object') {
      d.scores = {} as PmSensitivity6dScores
      changed = true
    }

    for (const axis of PM_SENSITIVITY_6D_AXIS_ORDER) {
      if (!d.axes[axis]) {
        d.axes[axis] = {
          id: axis,
          title: PM_SENSITIVITY_6D_DEFAULT_TITLE[axis],
        }
        changed = true
      }
    }

    // 旧 1–4 环吸附分制：若当前最大分 ≤4，一次性 ×25 迁到 0–100
    const scoreVals = PM_SENSITIVITY_6D_AXIS_ORDER.map((a) => Number(d.scores[a]))
    const finite = scoreVals.filter((n) => Number.isFinite(n))
    if (finite.length > 0) {
      const maxScore = Math.max(...finite)
      if (maxScore <= 4) {
        const nextScores = { ...d.scores }
        for (const axis of PM_SENSITIVITY_6D_AXIS_ORDER) {
          const raw = Number(d.scores[axis])
          const base = Number.isFinite(raw) ? raw : 0
          nextScores[axis] = Math.min(100, Math.max(0, Math.round(base * 25)))
        }
        d.scores = nextScores
        changed = true
      }
    }

    for (const axis of PM_SENSITIVITY_6D_AXIS_ORDER) {
      const raw = Number(d.scores[axis])
      if (!Number.isFinite(raw)) {
        d.scores[axis] = 0
        changed = true
      } else {
        const clamped = Math.min(100, Math.max(0, Math.round(raw)))
        if (clamped !== d.scores[axis]) {
          d.scores[axis] = clamped
          changed = true
        }
      }
    }

    const byId = new Map(d.blocks.map((b) => [b.id as string, b]))
    const next = PM_SENSITIVITY_6D_AXIS_ORDER.map((axis) => {
      const existing = byId.get(axis)
      const title =
        d.axes[axis]?.title || PM_SENSITIVITY_6D_DEFAULT_TITLE[axis] || axis
      if (existing) {
        if (existing.title !== title) {
          changed = true
          return { ...existing, id: axis, title }
        }
        return { ...existing, id: axis }
      }
      changed = true
      return {
        id: axis,
        title,
        items: [
          {
            id: createItemId(),
            text: '',
            style: { color: '#3c4043', fontSize: 14, fontWeight: '500' as const },
          },
        ],
      }
    })

    if (
      changed ||
      d.blocks.length !== next.length ||
      d.blocks.some((b, i) => b.id !== next[i].id)
    ) {
      d.blocks = next
      markDirty()
      return true
    }
    return false
  }

  function asPmCompetency(): PmCompetencyDocumentJSON | null {
    return isPmCompetencyDoc(current_data.value) ? current_data.value : null
  }

  function updatePmCompetencyScore(
    axis: PmCompetencyAxisId,
    value: number,
  ): boolean {
    const d = asPmCompetency()
    if (!d) return false
    const raw = Number(value)
    if (!Number.isFinite(raw)) return false
    const v = Math.min(100, Math.max(0, raw))
    d.scores = { ...d.scores, [axis]: v }
    markDirty()
    return true
  }

  function updatePmCompetencyScores(
    patch: Partial<PmCompetencyScores>,
  ): boolean {
    const d = asPmCompetency()
    if (!d) return false
    const next = { ...d.scores }
    for (const key of Object.keys(patch) as PmCompetencyAxisId[]) {
      const raw = patch[key]
      if (raw == null) continue
      const n = Number(raw)
      if (!Number.isFinite(n)) continue
      next[key] = Math.min(100, Math.max(0, n))
    }
    d.scores = next
    markDirty()
    return true
  }


  const PM_COMPETENCY_AXIS_ORDER: PmCompetencyAxisId[] = [
    'awareness',
    'review',
    'execution',
    'plan',
    'proposal',
  ]

  /** 确保五轴各有一块 RTE（替换旧 notes；缺轴则补齐） */
  function ensurePmCompetencyBlocks(): boolean {
    const d = asPmCompetency()
    if (!d) return false
    if (!Array.isArray(d.blocks)) {
      d.blocks = []
    }
    if (!d.axes || typeof d.axes !== 'object') {
      d.axes = {} as PmCompetencyDocumentJSON['axes']
    }
    for (const axis of PM_COMPETENCY_AXIS_ORDER) {
      if (!d.axes[axis]) {
        d.axes[axis] = { id: axis, title: axis }
      }
    }
    const byId = new Map(d.blocks.map((b) => [b.id, b]))
    let changed = false
    const next = PM_COMPETENCY_AXIS_ORDER.map((axis) => {
      const existing = byId.get(axis)
      const title = d.axes[axis]?.title || axis
      if (existing) {
        if (existing.title !== title) {
          changed = true
          return { ...existing, title }
        }
        return existing
      }
      changed = true
      return {
        id: axis,
        title,
        items: [
          {
            id: createItemId(),
            text: '',
            style: { color: '#3c4043', fontSize: 14, fontWeight: '500' as const },
          },
        ],
      }
    })
    if (
      changed ||
      d.blocks.length !== next.length ||
      d.blocks.some((b, i) => b.id !== next[i].id)
    ) {
      d.blocks = next
      markDirty()
      return true
    }
    return false
  }



  function asScientificMeeting10p(): ScientificMeeting10pDocumentJSON | null {
    return isScientificMeeting10pDoc(current_data.value) ? current_data.value : null
  }

  function updateScientificMeeting10pScore(
    axis: ScientificMeeting10pAxisId,
    value: number,
  ): boolean {
    const d = asScientificMeeting10p()
    if (!d) return false
    const raw = Number(value)
    if (!Number.isFinite(raw)) return false
    const v = Math.min(100, Math.max(0, raw))
    d.scores = { ...d.scores, [axis]: v }
    markDirty()
    return true
  }

  function updateScientificMeeting10pScores(
    patch: Partial<ScientificMeeting10pScores>,
  ): boolean {
    const d = asScientificMeeting10p()
    if (!d) return false
    const next = { ...d.scores }
    for (const key of Object.keys(patch) as ScientificMeeting10pAxisId[]) {
      const raw = patch[key]
      if (raw == null) continue
      const n = Number(raw)
      if (!Number.isFinite(n)) continue
      next[key] = Math.min(100, Math.max(0, n))
    }
    d.scores = next
    markDirty()
    return true
  }

  const SM10P_AXIS_ORDER: ScientificMeeting10pAxisId[] = [
    'democratic',
    'implementable',
    'motivating',
    'inspiring',
    'devoting',
    'efficient',
    'learning',
    'responsible',
    'pragmatic',
    'friendly',
  ]

  const SM10P_DEFAULT_TITLE: Record<ScientificMeeting10pAxisId, string> = {
    democratic: '民主',
    implementable: '落实',
    motivating: '激发',
    inspiring: '点燃',
    devoting: '投入',
    efficient: '高效',
    learning: '学习',
    responsible: '责任',
    pragmatic: '务实',
    friendly: '良性',
  }

  /** 确保十瓣各有一块 RTE（缺轴则补齐） */
  function ensureScientificMeeting10pBlocks(): boolean {
    const d = asScientificMeeting10p()
    if (!d) return false
    if (!Array.isArray(d.blocks)) {
      d.blocks = []
    }
    if (!d.axes || typeof d.axes !== 'object') {
      d.axes = {} as ScientificMeeting10pDocumentJSON['axes']
    }
    if (!d.scores || typeof d.scores !== 'object') {
      d.scores = {} as ScientificMeeting10pScores
    }
    for (const axis of SM10P_AXIS_ORDER) {
      if (!d.axes[axis]) {
        d.axes[axis] = { id: axis, title: SM10P_DEFAULT_TITLE[axis] }
      }
      if (d.scores[axis] == null || !Number.isFinite(Number(d.scores[axis]))) {
        d.scores[axis] = 75
      }
    }
    const byId = new Map(d.blocks.map((b) => [b.id, b]))
    let changed = false
    const next = SM10P_AXIS_ORDER.map((axis) => {
      const existing = byId.get(axis)
      const title = d.axes[axis]?.title || SM10P_DEFAULT_TITLE[axis]
      if (existing) {
        if (existing.title !== title) {
          changed = true
          return { ...existing, title }
        }
        return existing
      }
      changed = true
      return {
        id: axis,
        title,
        items: [
          {
            id: createItemId(),
            text: '',
            style: { color: '#3c4043', fontSize: 14, fontWeight: '500' as const },
          },
        ],
      }
    })
    if (
      changed ||
      d.blocks.length !== next.length ||
      d.blocks.some((b, i) => b.id !== next[i].id)
    ) {
      d.blocks = next
      markDirty()
      return true
    }
    return false
  }


  function asProductFeatures5d(): ProductFeatures5dDocumentJSON | null {
    return isProductFeatures5dDoc(current_data.value) ? current_data.value : null
  }

  function updateProductFeatures5dScore(
    axis: ProductFeatures5dAxisId,
    value: number,
  ): boolean {
    const d = asProductFeatures5d()
    if (!d) return false
    const raw = Number(value)
    if (!Number.isFinite(raw)) return false
    const v = Math.min(100, Math.max(0, raw))
    d.scores = { ...d.scores, [axis]: v }
    markDirty()
    return true
  }

  function updateProductFeatures5dScores(
    patch: Partial<ProductFeatures5dScores>,
  ): boolean {
    const d = asProductFeatures5d()
    if (!d) return false
    const next = { ...d.scores }
    for (const key of Object.keys(patch) as ProductFeatures5dAxisId[]) {
      const raw = patch[key]
      if (raw == null) continue
      const n = Number(raw)
      if (!Number.isFinite(n)) continue
      next[key] = Math.min(100, Math.max(0, n))
    }
    d.scores = next
    markDirty()
    return true
  }

  const PRODUCT_FEATURES_5D_AXIS_ORDER: ProductFeatures5dAxisId[] = [
    'openness',
    'engagement',
    'error_prone',
    'iterativity',
    'innovation',
  ]

  const PRODUCT_FEATURES_5D_DEFAULT_TITLE: Record<ProductFeatures5dAxisId, string> = {
    openness: '开放性',
    engagement: '投入性',
    error_prone: '易错性',
    iterativity: '迭代性',
    innovation: '创新性',
  }

  /** 确保五轴各有一块 RTE（缺轴则补齐） */
  function ensureProductFeatures5dBlocks(): boolean {
    const d = asProductFeatures5d()
    if (!d) return false
    if (!Array.isArray(d.blocks)) {
      d.blocks = []
    }
    if (!d.axes || typeof d.axes !== 'object') {
      d.axes = {} as ProductFeatures5dDocumentJSON['axes']
    }
    if (!d.scores || typeof d.scores !== 'object') {
      d.scores = {} as ProductFeatures5dScores
    }
    for (const axis of PRODUCT_FEATURES_5D_AXIS_ORDER) {
      if (!d.axes[axis]) {
        d.axes[axis] = {
          id: axis,
          title: PRODUCT_FEATURES_5D_DEFAULT_TITLE[axis],
        }
      }
      if (d.scores[axis] == null || !Number.isFinite(Number(d.scores[axis]))) {
        const defaults: ProductFeatures5dScores = {
          openness: 100,
          engagement: 60,
          error_prone: 40,
          iterativity: 50,
          innovation: 100,
        }
        d.scores = { ...d.scores, [axis]: defaults[axis] }
      }
    }
    const byId = new Map(d.blocks.map((b) => [b.id, b]))
    let changed = false
    const next = PRODUCT_FEATURES_5D_AXIS_ORDER.map((axis) => {
      const existing = byId.get(axis)
      const title =
        d.axes[axis]?.title || PRODUCT_FEATURES_5D_DEFAULT_TITLE[axis] || axis
      if (existing) {
        if (existing.title !== title) {
          changed = true
          return { ...existing, title }
        }
        return existing
      }
      changed = true
      return {
        id: axis,
        title,
        items: [
          {
            id: createItemId(),
            text: '',
            style: { color: '#3c4043', fontSize: 14, fontWeight: '500' as const },
          },
        ],
      }
    })
    if (
      changed ||
      d.blocks.length !== next.length ||
      d.blocks.some((b, i) => b.id !== next[i].id)
    ) {
      d.blocks = next
      markDirty()
      return true
    }
    return false
  }



  function asManjuTeardown5d(): ManjuTeardown5dDocumentJSON | null {
    return isManjuTeardown5dDoc(current_data.value) ? current_data.value : null
  }

  function updateManjuTeardown5dScore(
    axis: ManjuTeardown5dAxisId,
    value: number,
  ): boolean {
    const d = asManjuTeardown5d()
    if (!d) return false
    const raw = Number(value)
    if (!Number.isFinite(raw)) return false
    const v = Math.min(100, Math.max(0, raw))
    d.scores = { ...d.scores, [axis]: v }
    markDirty()
    return true
  }

  function updateManjuTeardown5dScores(
    patch: Partial<ManjuTeardown5dScores>,
  ): boolean {
    const d = asManjuTeardown5d()
    if (!d) return false
    const next = { ...d.scores }
    for (const key of Object.keys(patch) as ManjuTeardown5dAxisId[]) {
      const raw = patch[key]
      if (raw == null) continue
      const n = Number(raw)
      if (!Number.isFinite(n)) continue
      next[key] = Math.min(100, Math.max(0, n))
    }
    d.scores = next
    markDirty()
    return true
  }

  const MANJU_TEARDOWN_5D_AXIS_ORDER: ManjuTeardown5dAxisId[] = [
    'role',
    'storyboard',
    'rhythm',
    'audio',
    'packaging',
  ]

  const MANJU_TEARDOWN_5D_DEFAULT_TITLE: Record<ManjuTeardown5dAxisId, string> = {
    role: '角色',
    storyboard: '分镜',
    rhythm: '图文视频',
    audio: '配音音效',
    packaging: '剪辑包装',
  }

  /**
   * 漫剧五维：取模板里该轴的默认拆解文案（深拷贝，避免与模板共享引用）。
   * 模板该轴本身为空时返回 []。
   */
  function manjuTeardown5dTemplateItems(axis: ManjuTeardown5dAxisId): QuadrantItem[] {
    const tpl = manjuTeardown5dTemplate as ManjuTeardown5dDocumentJSON
    const block = Array.isArray(tpl.blocks)
      ? tpl.blocks.find((b) => b.id === axis)
      : undefined
    if (!block || !Array.isArray(block.items)) return []
    if (blockItemsAreBlank(block.items)) return []
    return cloneDoc(block.items)
  }

  /** 块内所有条目都没有可见文字（含 <p></p> 之类的空 HTML） */
  function blockItemsAreBlank(items: QuadrantItem[] | undefined | null): boolean {
    if (!Array.isArray(items) || items.length === 0) return true
    return items.every((it) => {
      const text = typeof it?.text === 'string' ? it.text : ''
      // 图片 / 视频 / 嵌入等无文字内容也算「有内容」，不能被模板覆盖
      if (/<(img|video|audio|iframe|svg|table|hr)\b|data-type=/i.test(text)) return false
      const plain = text
        .replace(/<br\s*\/?>/gi, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/<[^>]+>/g, '')
        .trim()
      return plain.length === 0
    })
  }

  function ensureManjuTeardown5dBlocks(): boolean {
    const d = asManjuTeardown5d()
    if (!d) return false
    if (!Array.isArray(d.blocks)) {
      d.blocks = []
    }
    if (!d.axes || typeof d.axes !== 'object') {
      d.axes = {} as ManjuTeardown5dDocumentJSON['axes']
    }
    if (!d.scores || typeof d.scores !== 'object') {
      d.scores = {} as ManjuTeardown5dScores
    }
    for (const axis of MANJU_TEARDOWN_5D_AXIS_ORDER) {
      if (!d.axes[axis]) {
        d.axes[axis] = {
          id: axis,
          title: MANJU_TEARDOWN_5D_DEFAULT_TITLE[axis],
        }
      }
      if (d.scores[axis] == null || !Number.isFinite(Number(d.scores[axis]))) {
        const defaults: ManjuTeardown5dScores = {
          role: 80,
          storyboard: 70,
          rhythm: 65,
          audio: 55,
          packaging: 75,
        }
        d.scores = { ...d.scores, [axis]: defaults[axis] }
      }
    }
    const byId = new Map(d.blocks.map((b) => [b.id, b]))
    let changed = false
    const next = MANJU_TEARDOWN_5D_AXIS_ORDER.map((axis) => {
      const existing = byId.get(axis)
      const title =
        d.axes[axis]?.title || MANJU_TEARDOWN_5D_DEFAULT_TITLE[axis] || axis
      if (existing) {
        // 旧文档（模板填充前创建）该轴只有空条目：从模板回填默认拆解文案。
        // 只要该轴已有任何文字就不覆盖，避免冲掉用户自己写的内容。
        const blank = blockItemsAreBlank(existing.items)
        const seed = blank ? manjuTeardown5dTemplateItems(axis) : []
        if (existing.title !== title || seed.length > 0) {
          changed = true
          return {
            ...existing,
            title,
            ...(seed.length > 0 ? { items: seed } : {}),
          }
        }
        return existing
      }
      changed = true
      const seeded = manjuTeardown5dTemplateItems(axis)
      return {
        id: axis,
        title,
        items:
          seeded.length > 0
            ? seeded
            : [
                {
                  id: createItemId(),
                  text: '',
                  style: { color: '#3c4043', fontSize: 14, fontWeight: '500' as const },
                },
              ],
      }
    })
    if (
      changed ||
      d.blocks.length !== next.length ||
      d.blocks.some((b, i) => b.id !== next[i].id)
    ) {
      d.blocks = next
      markDirty()
      return true
    }
    return false
  }


  function asPmSolutionTriangle(): PmSolutionTriangleDocumentJSON | null {
    return isPmSolutionTriangleDoc(current_data.value) ? current_data.value : null
  }

  function updatePmSolutionTriangleScore(
    axis: PmSolutionTriangleAxisId,
    value: number,
  ): boolean {
    const d = asPmSolutionTriangle()
    if (!d) return false
    const raw = Number(value)
    if (!Number.isFinite(raw)) return false
    const v = Math.min(100, Math.max(0, raw))
    d.scores = { ...d.scores, [axis]: v }
    markDirty()
    return true
  }

  function updatePmSolutionTriangleScores(
    patch: Partial<PmSolutionTriangleScores>,
  ): boolean {
    const d = asPmSolutionTriangle()
    if (!d) return false
    const next = { ...d.scores }
    for (const key of Object.keys(patch) as PmSolutionTriangleAxisId[]) {
      const raw = patch[key]
      if (raw == null) continue
      const n = Number(raw)
      if (!Number.isFinite(n)) continue
      next[key] = Math.min(100, Math.max(0, n))
    }
    d.scores = next
    markDirty()
    return true
  }

  const PM_SOLUTION_TRIANGLE_AXIS_ORDER: PmSolutionTriangleAxisId[] = [
    'roi',
    'opportunity_cost',
    'opportunity_window',
  ]

  /** 确保三轴各有一块 RTE（替换旧 notes；缺轴则补齐） */
  function ensurePmSolutionTriangleBlocks(): boolean {
    const d = asPmSolutionTriangle()
    if (!d) return false
    if (!Array.isArray(d.blocks)) {
      d.blocks = []
    }
    if (!d.axes || typeof d.axes !== 'object') {
      d.axes = {} as PmSolutionTriangleDocumentJSON['axes']
    }
    for (const axis of PM_SOLUTION_TRIANGLE_AXIS_ORDER) {
      if (!d.axes[axis]) {
        d.axes[axis] = { id: axis, title: axis }
      }
    }
    const byId = new Map(d.blocks.map((b) => [b.id, b]))
    let changed = false
    const next = PM_SOLUTION_TRIANGLE_AXIS_ORDER.map((axis) => {
      const existing = byId.get(axis)
      const title = d.axes[axis]?.title || axis
      if (existing) {
        if (existing.title !== title) {
          changed = true
          return { ...existing, title }
        }
        return existing
      }
      changed = true
      return {
        id: axis,
        title,
        items: [
          {
            id: createItemId(),
            text: '',
            style: { color: '#3c4043', fontSize: 14, fontWeight: '500' as const },
          },
        ],
      }
    })
    // drop legacy notes / unknown blocks
    if (
      changed ||
      d.blocks.length !== next.length ||
      d.blocks.some((b, i) => b.id !== next[i].id)
    ) {
      d.blocks = next
      markDirty()
      return true
    }
    return false
  }


  const IPO_BLOCK_ORDER: IpoBlockId[] = [
    'input',
    'process',
    'output',
    'goal',
    'pattern',
    'feedback',
  ]

  const IPO_DEFAULT_TITLE: Record<IpoBlockId, string> = {
    input: '输入',
    process: '处理',
    output: '输出',
    goal: '目标',
    pattern: '模型',
    feedback: '反馈',
  }

  function asIpo(): IpoDocumentJSON | null {
    return isIpoDoc(current_data.value) ? current_data.value : null
  }

  /** 确保 IPO 六块各有一块 RTE（缺块则补齐；未知块丢弃） */
  function ensureIpoBlocks(): boolean {
    const d = asIpo()
    if (!d) return false
    if (!Array.isArray(d.blocks)) {
      d.blocks = []
    }
    const byId = new Map(d.blocks.map((b) => [b.id, b]))
    let changed = false
    const next = IPO_BLOCK_ORDER.map((id) => {
      const existing = byId.get(id)
      if (existing) {
        return existing
      }
      changed = true
      return {
        id,
        title: IPO_DEFAULT_TITLE[id],
        items: [
          {
            id: createItemId(),
            text: '',
            style: { color: '#3c4043', fontSize: 13, fontWeight: '500' as const },
          },
        ],
      }
    })
    if (
      changed ||
      d.blocks.length !== next.length ||
      d.blocks.some((b, i) => b.id !== next[i].id)
    ) {
      d.blocks = next
      markDirty()
      return true
    }
    return false
  }


  const DP_BLOCK_ORDER: DeliberatePracticeBlockId[] = [
    'premise',
    'node_a',
    'node_b',
    'node_c',
    'node_d',
  ]

  const DP_DEFAULT_TITLE: Record<DeliberatePracticeBlockId, string> = {
    premise: '前提要点',
    node_a: 'A.固定套路',
    node_b: 'B.非舒适区',
    node_c: 'C.及时反馈',
    node_d: 'D.大量重复',
  }

  function asDeliberatePractice(): DeliberatePracticeDocumentJSON | null {
    return isDeliberatePracticeDoc(current_data.value) ? current_data.value : null
  }

  /** 确保刻意练习五块各有一块 RTE（缺块则补齐；保留已有 items） */
  function ensureDeliberatePracticeBlocks(): boolean {
    const d = asDeliberatePractice()
    if (!d) return false
    if (!Array.isArray(d.blocks)) {
      d.blocks = []
    }
    const byId = new Map(d.blocks.map((b) => [b.id, b]))
    let changed = false
    const next = DP_BLOCK_ORDER.map((id) => {
      const existing = byId.get(id)
      if (existing) {
        return existing
      }
      changed = true
      return {
        id,
        title: DP_DEFAULT_TITLE[id],
        items: [
          {
            id: createItemId(),
            text: '',
            style: { color: '#3c4043', fontSize: 14, fontWeight: '500' as const },
          },
        ],
      }
    })
    if (
      changed ||
      d.blocks.length !== next.length ||
      d.blocks.some((b, i) => b.id !== next[i].id)
    ) {
      d.blocks = next
      markDirty()
      return true
    }
    return false
  }

  /* ---- 苦练基本功三环分析法 ---- */
  const TRB_BLOCK_ORDER: ThreeRingBasicsRegionId[] = [
    'ring_practical',
    'ring_trainable',
    'ring_value',
    'hex_concreteness',
    'hex_scenario',
    'hex_independence',
    'hex_verifiability',
    'hex_compounding',
    'hex_repeatability',
    'overlap_value_low',
    'overlap_not_trainable',
    'overlap_too_vague',
    'core',
  ]

  const TRB_DEFAULT_TITLE: Record<ThreeRingBasicsRegionId, string> = {
    ring_practical: '足够务实',
    ring_trainable: '足够可练',
    ring_value: '足够价值',
    hex_concreteness: '具体性',
    hex_scenario: '场景性',
    hex_independence: '独立性',
    hex_verifiability: '检验性',
    hex_compounding: '复利性',
    hex_repeatability: '重复性',
    overlap_value_low: '价值低',
    overlap_not_trainable: '不可练',
    overlap_too_vague: '太虚了',
    core: '关键基本功',
  }

  function asThreeRingBasics(): ThreeRingBasicsDocumentJSON | null {
    return isThreeRingBasicsDoc(current_data.value)
      ? current_data.value
      : null
  }

  /** 确保三环分析法的 13 个区域各有一块可编辑正文（缺块则补齐） */
  function ensureThreeRingBasicsBlocks(): boolean {
    const d = asThreeRingBasics()
    if (!d) return false
    if (!Array.isArray(d.blocks)) {
      d.blocks = []
    }
    const byId = new Map(
      d.blocks.map((b) => [b.id as ThreeRingBasicsRegionId, b]),
    )
    let changed = false
    const next = TRB_BLOCK_ORDER.map((id) => {
      const existing = byId.get(id)
      if (existing) return existing
      changed = true
      return {
        id,
        title: TRB_DEFAULT_TITLE[id],
        items: [
          {
            id: createItemId(),
            text: '',
            style: {
              color: '#3c4043',
              fontSize: 12,
              fontWeight: '500' as const,
            },
          },
        ],
      }
    })
    if (
      changed ||
      d.blocks.length !== next.length ||
      d.blocks.some((b, i) => b.id !== next[i].id)
    ) {
      d.blocks = next
      markDirty()
      return true
    }
    return false
  }

  /* ---- 上下文六要素 ---- */
  function asContextSixElements(): ContextSixElementsDocumentJSON | null {
    return isContextSixElementsDoc(current_data.value)
      ? current_data.value
      : null
  }

  /** 确保上下文六要素画布有一块富文本正文（缺块则按六段规格补齐） */
  function ensureContextSixElementsBlocks(): boolean {
    const d = asContextSixElements()
    if (!d) return false
    if (!Array.isArray(d.blocks)) {
      d.blocks = []
    }
    const existing = d.blocks.find((b) => b.id === CONTEXT_SIX_ELEMENTS_BLOCK_ID)
    if (existing) {
      if (!Array.isArray(existing.items)) {
        existing.items = []
        markDirty()
        return true
      }
      return false
    }
    d.blocks = [
      {
        id: CONTEXT_SIX_ELEMENTS_BLOCK_ID,
        title: '上下文六要素',
        items: buildContextSixElementsItems(),
      },
    ]
    markDirty()
    return true
  }

  /* ---- 领导核心价值驱动三角 ---- */
  const LT_BLOCK_ORDER: LeadershipTriangleRegionId[] = [
    'top_exchange',
    'apex',
    'pyramid_1',
    'pyramid_2',
    'pyramid_3',
    'pyramid_4',
    'pyramid_5',
    'challenge',
    'stable',
    'difficulty',
    'management',
    'power',
  ]

  const LT_DEFAULT_TITLE: Record<LeadershipTriangleRegionId, string> = {
    top_exchange: '心甘情愿',
    apex: '领导力 / 高水平影响力',
    pyramid_1: '第1层',
    pyramid_2: '第2层',
    pyramid_3: '难题',
    pyramid_4: '第4层',
    pyramid_5: '第5层',
    challenge: '挑战现状',
    stable: '稳定运营',
    difficulty: '难度越大',
    management: '管理 / 确定执行',
    power: '权力 / 强制执行',
  }

  function asLeadershipTriangle(): LeadershipTriangleDocumentJSON | null {
    return isLeadershipTriangleDoc(current_data.value)
      ? current_data.value
      : null
  }

  /** 确保领导力三角的 12 个区域各有一块可编辑正文（缺块则补齐） */
  function ensureLeadershipTriangleBlocks(): boolean {
    const d = asLeadershipTriangle()
    if (!d) return false
    if (!Array.isArray(d.blocks)) {
      d.blocks = []
    }
    const byId = new Map(
      d.blocks.map((b) => [b.id as LeadershipTriangleRegionId, b]),
    )
    let changed = false
    const next = LT_BLOCK_ORDER.map((id) => {
      const existing = byId.get(id)
      if (existing) return existing
      changed = true
      return {
        id,
        title: LT_DEFAULT_TITLE[id],
        items: [
          {
            id: createItemId(),
            text: '',
            style: {
              color: '#3c4043',
              fontSize: 12,
              fontWeight: '500' as const,
            },
          },
        ],
      }
    })
    if (
      changed ||
      d.blocks.length !== next.length ||
      d.blocks.some((b, i) => b.id !== next[i].id)
    ) {
      d.blocks = next
      markDirty()
      return true
    }
    return false
  }


  /** 进阶版：每个 ● 提示独立 RTE；升级旧 demand_upper 等合并块 */
  function ensureFiveStepProBlocks(): boolean {
    if (!isFiveStepProDoc(current_data.value)) return false
    const d = current_data.value
    const template = fiveStepProTemplate as FiveStepProDocumentJSON
    const requiredIds = template.blocks.map((b) => b.id)
    const byId = new Map<string, (typeof d.blocks)[number]>(
      (Array.isArray(d.blocks) ? d.blocks : []).map((b) => [b.id, b]),
    )
    const missing = requiredIds.some((id) => !byId.has(id))
    const legacyIds = [
      'demand_upper',
      'solution_upper',
      'business_upper',
      'growth_upper',
    ]
    const hasLegacy = legacyIds.some((id) => byId.has(id))

    if (!missing && !hasLegacy) {
      // still sync columns section shape if drifted
      const colSame =
        Array.isArray(d.columns) &&
        d.columns.length === template.columns.length &&
        d.columns.every((c, i) => {
          const tc = template.columns[i]
          return (
            c.id === tc.id &&
            Array.isArray(c.sections) &&
            c.sections.length === tc.sections.length &&
            c.sections.every(
              (s, j) =>
                s.blockId === tc.sections[j].blockId &&
                s.label === tc.sections[j].label &&
                s.tone === tc.sections[j].tone,
            )
          )
        })
      if (colSame) return false
    }

    // Preserve user content on surviving / new ids; drop legacy uppers
    const nextBlocks = template.blocks.map((tb) => {
      const existing = byId.get(tb.id)
      if (existing) {
        return {
          id: tb.id,
          title: existing.title || tb.title,
          keyword: existing.keyword != null ? existing.keyword : tb.keyword,
          items: Array.isArray(existing.items) ? existing.items : [],
        }
      }
      return {
        id: tb.id,
        title: tb.title,
        keyword: tb.keyword,
        items: [],
      }
    })

    d.columns = template.columns.map((c) => ({
      id: c.id,
      header: c.header,
      footerLabel: c.footerLabel,
      sections: c.sections.map((s) => ({
        blockId: s.blockId,
        label: s.label,
        tone: s.tone,
      })),
    }))
    if (!d.footer && template.footer) d.footer = template.footer
    d.blocks = nextBlocks
    markDirty()
    return true
  }


  /** 挑战版：六列 + 每要点独立 RTE；缺块/旧单列 blob 时用模板默认 items */
  function ensureFiveStepChallengeBlocks(): boolean {
    if (!isFiveStepChallengeDoc(current_data.value)) return false
    const d = current_data.value
    const template = fiveStepChallengeTemplate as FiveStepChallengeDocumentJSON
    const requiredIds = template.blocks.map((b) => b.id)
    const byId = new Map<string, (typeof d.blocks)[number]>(
      (Array.isArray(d.blocks) ? d.blocks : []).map((b) => [b.id, b]),
    )
    const missing = requiredIds.some((id) => !byId.has(id))
    // 旧版整列 blob + 商业模式曾拆的 business_unit / business_roi（保留 business_unit_io + business_roi；增长为 metric/channel/five_forces）
    const legacyIds = [
      'hypothesis',
      'demand',
      'solution',
      'business',
      'growth',
      'moat',
      'business_unit',
      'growth_channel_now',
      'growth_channel_future',
      'growth_flywheel',
    ]
    const hasLegacy = legacyIds.some((id) => byId.has(id))

    const colSame =
      Array.isArray(d.columns) &&
      d.columns.length === template.columns.length &&
      d.columns.every((c, i) => {
        const tc = template.columns[i]
        return (
          c.id === tc.id &&
          c.header === tc.header &&
          c.footerLabel === tc.footerLabel &&
          Array.isArray(c.sections) &&
          c.sections.length === tc.sections.length &&
          c.sections.every(
            (s, j) =>
              s.blockId === tc.sections[j].blockId &&
              s.label === tc.sections[j].label &&
              s.tone === tc.sections[j].tone,
          )
        )
      })

    if (!missing && !hasLegacy && colSame) return false

    // Preserve user content on surviving tip ids; drop legacy single-column blobs
    const nextBlocks = template.blocks.map((tb) => {
      const existing = byId.get(tb.id)
      if (existing) {
        return {
          id: tb.id,
          title: existing.title || tb.title,
          keyword: existing.keyword != null ? existing.keyword : tb.keyword,
          items: Array.isArray(existing.items)
            ? existing.items
            : JSON.parse(JSON.stringify(tb.items)),
        }
      }
      return {
        id: tb.id,
        title: tb.title,
        keyword: tb.keyword,
        items: JSON.parse(JSON.stringify(tb.items)),
      }
    })

    d.columns = template.columns.map((c) => ({
      id: c.id,
      header: c.header,
      footerLabel: c.footerLabel,
      sections: c.sections.map((s) => ({
        blockId: s.blockId,
        label: s.label,
        tone: s.tone,
      })),
    }))
    if (!d.footer && template.footer) d.footer = template.footer
    d.blocks = nextBlocks
    markDirty()
    return true
  }

  function asDemandTriangle(): DemandTriangleDocumentJSON | null {
    return isDemandTriangleDoc(current_data.value) ? current_data.value : null
  }

  function ensureDemandDirection(
    id: string,
    partial?: Partial<DemandTriangleDirection>,
  ): DemandTriangleDirection | null {
    const doc = asDemandTriangle()
    if (!doc) return null
    const existing = doc.directions.find((d) => d.id === id)
    if (existing) return existing
    const next: DemandTriangleDirection = {
      id,
      color: partial?.color ?? 'rgba(100, 181, 246, 0.4)',
      stroke: partial?.stroke ?? '#42a5f5',
      scores: {
        universality: partial?.scores?.universality ?? 0.5,
        frequency: partial?.scores?.frequency ?? 0.5,
        rigidity: partial?.scores?.rigidity ?? 0.5,
      },
    }
    doc.directions = [...doc.directions, next]
    markDirty()
    return next
  }

  function updateDemandDirectionScores(
    id: string,
    patch: Partial<DemandTriangleScores>,
  ): boolean {
    const doc = asDemandTriangle()
    if (!doc) return false
    const idx = doc.directions.findIndex((d) => d.id === id)
    if (idx < 0) {
      ensureDemandDirection(id)
      const again = doc.directions.findIndex((d) => d.id === id)
      if (again < 0) return false
      const d = doc.directions[again]
      doc.directions[again] = {
        ...d,
        scores: { ...d.scores, ...patch },
      }
      markDirty()
      return true
    }
    const d = doc.directions[idx]
    const next = doc.directions.slice()
    next[idx] = {
      ...d,
      scores: { ...d.scores, ...patch },
    }
    doc.directions = next
    markDirty()
    return true
  }

  function removeDemandDirection(id: string): boolean {
    const doc = asDemandTriangle()
    if (!doc) return false
    const before = doc.directions.length
    doc.directions = doc.directions.filter((d) => d.id !== id)
    const notesId = demandTriangleNotesBlockId(id)
    const beforeBlocks = doc.blocks.length
    doc.blocks = doc.blocks.filter((b) => b.id !== notesId)
    if (doc.directions.length === before && doc.blocks.length === beforeBlocks) {
      return false
    }
    markDirty()
    return true
  }

  /**
   * 确保每个业务方向都有 notes:<dirId> 描述块（全屏 RTE）。
   * 保留 legend；按当前方向 / 图例条目补齐；清理孤儿描述块。
   */
  function ensureDemandTriangleNotesBlocks(): boolean {
    const doc = asDemandTriangle()
    if (!doc) return false
    if (!Array.isArray(doc.blocks)) {
      doc.blocks = []
    }
    if (!Array.isArray(doc.directions)) {
      doc.directions = []
    }

    const legend =
      doc.blocks.find((b) => b.id === 'legend') ??
      ({
        id: 'legend' as const,
        title: '业务方向',
        items: [],
      })

    const dirIds = new Set<string>()
    for (const d of doc.directions) dirIds.add(d.id)
    for (const it of legend.items ?? []) dirIds.add(it.id)

    const byId = new Map(doc.blocks.map((b) => [b.id, b]))
    const notesBlocks: DemandTriangleNotesBlock[] = []
    let changed = false

    for (const dirId of dirIds) {
      const nid = demandTriangleNotesBlockId(dirId)
      const existing = byId.get(nid) as DemandTriangleNotesBlock | undefined
      const legendItem = (legend.items ?? []).find((it) => it.id === dirId)
      const plain = (legendItem?.text ?? '')
        .replace(/<[^>]+>/g, '')
        .trim()
      const title = plain ? `${plain} · 描述` : '业务方向 · 描述'
      if (existing) {
        if (existing.title !== title) {
          changed = true
          notesBlocks.push({ ...existing, title })
        } else {
          notesBlocks.push(existing)
        }
      } else {
        changed = true
        notesBlocks.push({
          id: nid,
          title,
          items: [
            {
              id: createItemId(),
              text: '',
              style: {
                color: '#3c4043',
                fontSize: 14,
                fontWeight: '500' as const,
              },
            },
          ],
        })
      }
    }

    const keptOthers = doc.blocks.filter((b) => {
      if (b.id === 'legend') return false
      const dir = parseDemandTriangleNotesDirId(String(b.id))
      if (dir != null) return false
      return true
    })

    const next = [legend, ...notesBlocks, ...keptOthers]
    const sameLength = next.length === doc.blocks.length
    const sameIds =
      sameLength && next.every((b, i) => b.id === doc.blocks[i]?.id)
    const sameTitles =
      sameIds &&
      next.every((b, i) => {
        const prev = doc.blocks[i]
        return !prev || prev.title === b.title
      })
    if (changed || !sameIds || !sameTitles) {
      doc.blocks = next
      markDirty()
      return true
    }
    return false
  }

  /** 统一按容器更新条目（象限 position 或 blockId） */
  function updateItemByContainer(
    container: { kind: 'quadrant'; position: QuadrantPosition } | { kind: 'block'; blockId: string },
    id: string,
    patch: { text?: string; style?: QuadrantItemStyle | null },
  ): boolean {
    if (container.kind === 'quadrant') {
      return updateItem(container.position, id, patch)
    }
    return updateBlockItem(container.blockId, id, patch)
  }

  return {
    current_data,
    dirty,
    editSeq,
    save_version,
    head_revision_id,
    document_id,
    loaded_canvas_type,
    loaded_project_id,
    activeTemplateId,
    loading,
    saving,
    localPersistError,
    remoteSaveNotice,
    conflict,
    payloadTooLarge,
    discardConflict,
    restoreConflictDraft,
    restoreRevision,
    doc_title,
    doc_notes,
    created_at,
    updated_at,
    title,
    hasDocument,
    isDualTriangle,
    isYModel,
    isDeliberatePractice,
    isDemandTriangle,
    isFiveStep,
    isFiveStepDivision,
    isFiveStepBasic,
    isFiveStepAdvanced,
    isFiveStepPro,
    isFiveStepChallenge,
    isAiTradeoff,
    isProductContent,
    isOscar,
    isIndustryAnalysis,
    isKeyResistance,
    isConversionTradeoff,
    isIndustryForecast,
    isScientificMeeting,
    isIncidentReview,
    isAnnualSummary,
    isPeriodSummary,
    isDeepReview,
    isQuadrant,
    loadFromTemplate,
    resetToTemplate,
    load,
    save,
    flushPendingSave,
    createOnServer,
    cloneCurrent,
    ensureServerDocument,
    checkpoint,
    listMyDocuments,
    persistLocal,
    persistLocalMeta,
    loadLocal,
    loadLocalMeta,
    setDocTitle,
    setDocNotes,
    mountDocContext,
    restoreDocContext,
    exportJson,
    markDirty,
    mutateCanvas,
    setCanvasTheme,
    setCurrentData,
    addItem,
    updateItem,
    removeItem,
    addBlockItem,
    updateBlockKeyword,
    updateBlockItem,
    removeBlockItem,
    updateItemByContainer,
    ensureDemandDirection,
    updateDemandDirectionScores,
    removeDemandDirection,
    ensureDemandTriangleNotesBlocks,
    updatePmSensitivity6dScore,
    updatePmSensitivity6dScores,
    ensurePmSensitivity6dBlocks,
    updatePmCompetencyScore,
    updatePmCompetencyScores,
    ensurePmCompetencyBlocks,
    updateScientificMeeting10pScore,
    updateScientificMeeting10pScores,
    ensureScientificMeeting10pBlocks,
    updateProductFeatures5dScore,
    updateProductFeatures5dScores,
    ensureProductFeatures5dBlocks,
    updateManjuTeardown5dScore,
    updateManjuTeardown5dScores,
    ensureManjuTeardown5dBlocks,
    updatePmSolutionTriangleScore,
    updatePmSolutionTriangleScores,
    ensurePmSolutionTriangleBlocks,
    ensureIpoBlocks,
    ensureDeliberatePracticeBlocks,
    ensureThreeRingBasicsBlocks,
    ensureLeadershipTriangleBlocks,
    ensureContextSixElementsBlocks,
    ensureFiveStepProBlocks,
    ensureFiveStepChallengeBlocks,
    updateKeyResistanceRateLabel,
    addKeyResistanceRow,
    removeKeyResistanceRow,
    addGrowthAssumptionsRow,
    removeGrowthAssumptionsRow,
    updateConversionTradeoffPriorityLabel,
    addConversionTradeoffRow,
    removeConversionTradeoffRow,
    ensureRoiDecisionBlocks,
    updateRoiDecisionDimension,
    updateRoiDecisionDecision,
    updateRoiDecisionChoice,
    updateRoiDecisionVerdict,
    addRoiDecisionRow,
    removeRoiDecisionRow,
    updateIncidentReviewTimelineTime,
    addIncidentReviewTimelineRow,
    removeIncidentReviewTimelineRow,
    updateScientificMeetingMeta,
    updateDeepReviewMeta,
    setPanelToolbarOrder,
    getPanelPageSize,
    setPanelPageSize,
    setPanelPageMargin,
    setPanelPageChrome,
    getPanelHeadingAutoNum,
    setPanelHeadingAutoNum,
    setPanelCommentThreads,
    setPanelRevisions,
    setPanelMentionPermission,
    getPanelMentionPermission,
    setPanelWatermark,
    setPanelOutboundPolicy,
    setPanelAuditLog,
    setPanelToolbarGroupButtons,
    getPanelAttachments,
    addPanelAttachment,
    removePanelAttachment,
  }
})
