import type { Workspace } from './storage.ts'

const measurementId = 'G-7D5H1G0X6P'
const site = 'https://serhankeem.github.io/Class_Planner/'
export const consentKey = 'class-planner-analytics-consent-v1'
const disableFlag = 'ga-disable-G-7D5H1G0X6P'
const screens = {
  quick: 'Material Preparation', dashboard: 'Operations', schedule: 'Schedule', classes: 'Classes',
  inventory: 'Inventory', plan: 'Preparation', data: 'Settings',
} as const
type Screen = keyof typeof screens
export type Consent = 'granted' | 'denied' | null
type Event =
  | 'onboarding_start' | 'onboarding_complete' | 'demo_open'
  | 'class_create' | 'class_duplicate' | 'inventory_create' | 'inventory_update'
  | 'session_create' | 'session_update' | 'prep_plan_view' | 'checklist_complete'
  | 'csv_export' | 'backup_export' | 'backup_restore'

type TagWindow = Window & { dataLayer?: unknown[]; [disableFlag]?: boolean }
const tagWindow = window as TagWindow
const production = import.meta.env.PROD &&
  location.origin + location.pathname === site
const communitySources = ['naver_cafe', 'kakao_openchat', 'instagram'] as const
const referralSources: Record<string, string> = {
  'cafe.naver.com': 'naver_cafe',
  'open.kakao.com': 'kakao_openchat',
  'www.instagram.com': 'instagram',
  'l.instagram.com': 'instagram',
  'github.com': 'github',
  'www.google.com': 'google',
}
const originalUrl = new URL(location.href)
const source = communitySources.find(value => value === originalUrl.searchParams.get('utm_source'))
const campaign = source && originalUrl.searchParams.get('utm_medium') === 'community' &&
  originalUrl.searchParams.get('utm_campaign') === 'class_planner' ? source : undefined
let referringSource: string | undefined
if (document.referrer) {
  try {
    const referrer = new URL(document.referrer)
    if (referrer.origin !== originalUrl.origin) {
      referringSource = Object.hasOwn(referralSources, referrer.hostname) ? referralSources[referrer.hostname] : 'other'
    }
  } catch { /* An invalid referrer does not supply attribution. */ }
}
const attribution = campaign
  ? { campaign_source: campaign, campaign_medium: 'community', campaign_name: 'class_planner' }
  : referringSource ? { campaign_source: referringSource, campaign_medium: 'referral' } : {}

let consent: Consent = null
let tag: HTMLScriptElement | undefined
let ready = false
let unavailable = false
let previousPage: string | undefined
let previousPlan: string | null = null
const completedChecklists = new Set<string>()

export function readConsent(value?: string | null): Consent {
  try {
    const choice = value === undefined ? localStorage.getItem(consentKey) : value
    if (choice === 'granted' || choice === 'denied') return choice
  } catch { /* Storage can be unavailable in a private browser. */ }
  return null
}

function gtag(..._command: unknown[]) {
  // Google Tag expects the function's Arguments object in its data layer.
  tagWindow.dataLayer?.push(arguments)
}

function locationFor(screen: Screen) {
  return site + '?screen=' + screen
}

const privacy = {
  send_page_view: false,
  allow_google_signals: false,
  allow_ad_personalization_signals: false,
  cookie_domain: 'none',
  cookie_path: '/Class_Planner/',
  cookie_prefix: 'classplanner',
  cookie_flags: 'SameSite=Lax;Secure',
}

export function applyConsent(choice: Consent, remember = false) {
  if (remember) {
    try { localStorage.setItem(consentKey, choice ?? '') }
    catch { /* Apply the choice for this visit even if it cannot be saved. */ }
  }
  if (!production || consent === choice) return
  consent = choice
  tagWindow[disableFlag] = choice !== 'granted'
  previousPage = undefined
  previousPlan = null
  completedChecklists.clear()

  if (choice !== 'granted') {
    if (!ready) {
      tag?.remove()
      tag = undefined
      if (tagWindow.dataLayer) tagWindow.dataLayer.length = 0
    }
    // Do not send a consent-update ping on withdrawal.
    return
  }
  if (tag || ready || unavailable) return

  // Only the fixed campaign categories survive the landing URL. Do not expose
  // arbitrary query strings or fragments to an automatically collected hit.
  try { history.replaceState(history.state, '', site) }
  catch { unavailable = true; return }
  tagWindow.dataLayer = []
  gtag('js', new Date())
  gtag('set', {
    ...attribution, page_location: site, page_title: 'Class Planner',
    page_referrer: site, ignore_referrer: true,
    ads_data_redaction: true, url_passthrough: false,
  })
  gtag('consent', 'default', {
    analytics_storage: 'granted', ad_storage: 'denied',
    ad_user_data: 'denied', ad_personalization: 'denied',
  })
  gtag('config', measurementId, privacy)
  const script = document.createElement('script')
  tag = script
  script.async = true
  script.referrerPolicy = 'no-referrer'
  script.src = 'https://www.googletagmanager.com/gtag/js?id=' + measurementId
  script.onload = () => { if (tag === script) ready = true }
  script.onerror = () => {
    if (tag !== script) return
    unavailable = true
    tagWindow.dataLayer!.length = 0
    script.remove()
    tag = undefined
  }
  document.head.append(script)
}

function enabled() {
  return production && consent === 'granted' && !!tag && !unavailable
}

function categories(screen: Screen, workspace: Workspace) {
  return {
    planner_screen: screen,
    workspace_type: workspace === 'personal' ? 'personal' : 'demo',
    workspace_variant: workspace,
    page_location: locationFor(screen),
    page_title: screens[screen],
    page_referrer: site,
  }
}

export function event(name: Event, screen: Screen, workspace: Workspace) {
  if (enabled()) gtag('event', name, categories(screen, workspace))
}

export function observeScreen(screen: Screen, workspace: Workspace, planKey: string | null) {
  if (!enabled()) return
  const key = screen + ':' + workspace
  if (previousPage !== key) {
    previousPage = key
    previousPlan = null
    gtag('set', categories(screen, workspace))
    gtag('event', 'page_view', categories(screen, workspace))
  }
  if (planKey !== null && planKey !== previousPlan) {
    previousPlan = planKey
    event('prep_plan_view', screen, workspace)
  }
}

export function checklistCompleted(key: string, workspace: Workspace) {
  if (!enabled() || completedChecklists.has(key)) return
  completedChecklists.add(key)
  event('checklist_complete', 'plan', workspace)
}
