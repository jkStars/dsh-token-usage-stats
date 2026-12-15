import { useEffect, useState } from 'react'
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import { NS } from './locales.ts'
import css from './TokenUsageCostPill.module.css'

/** Props for the composer dock cost pill: session standard props plus the namespace translator. */
export type TokenUsageCostPillProps =
  PropsRuntime<'conversation.composer.dock'> & PropsLocale<typeof NS>

interface CostReading {
  readonly cost?: number | undefined
  readonly currency?: string | undefined
}

/** Display prefix for the configured currency; unknown codes stay as a trailing unit. */
function currencyPrefix(currency: string | undefined): string {
  switch (currency?.toUpperCase()) {
    case 'CNY':
    case 'RMB':
      return '¥'
    case 'USD':
      return '$'
    case 'EUR':
      return '€'
    case undefined:
      return ''
    default:
      return `${currency} `
  }
}

/** Render one session cost with the same two-decimal reading as the dashboard. */
function formatCost(cost: number): string {
  return cost.toFixed(cost > 0 && cost < 0.01 ? 4 : 2)
}

/**
 * Per-conversation spend pill shown in the composer dock. Polls the plugin's
 * own API with a session filter so the figure uses the configured peak and
 * off-peak price tiers for the record times.
 * @param props - session-scope standard props and the namespace translator.
 * @returns the amount reading, or null until the first reading arrives.
 */
export function TokenUsageCostPill({ sessionId, t }: TokenUsageCostPillProps) {
  const [reading, setReading] = useState<CostReading | null>(null)

  useEffect(() => {
    let cancelled = false
    setReading(null)
    const load = (): void => {
      const query = new URLSearchParams({ sessionId, granularity: 'day' })
      fetch(`/api/token-usage-stats?${query.toString()}`, { cache: 'no-store' })
        .then(async response => (response.ok ? await response.json() : null))
        .then((data) => {
          if (cancelled || data === null) return
          const snapshot = data as { currency?: string; totals?: { cost?: number } }
          setReading({
            ...(snapshot.currency === undefined ? {} : { currency: snapshot.currency }),
            ...(snapshot.totals?.cost === undefined ? {} : { cost: snapshot.totals.cost }),
          })
        })
        .catch(() => {
          // Keep the previous reading when one poll fails.
        })
    }
    load()
    const timer = setInterval(load, 10_000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [sessionId])

  if (reading === null) {
    return (
      <span className={css.anchor} data-composer-stat="token-usage-cost">
        <span className={css.pill}>…</span>
      </span>
    )
  }
  const amount = reading.cost === undefined
    ? t('costUnknown')
    : `${currencyPrefix(reading.currency)}${formatCost(reading.cost)}`
  return (
    <span className={css.anchor} data-composer-stat="token-usage-cost">
      <Tooltip
        label={reading.cost === undefined ? t('costUnknown') : `${t('costTitle')} · ${amount}`}
        side="top"
        portal
        delayMs={200}
      >
        <span className={css.pill}>{amount}</span>
      </Tooltip>
    </span>
  )
}
