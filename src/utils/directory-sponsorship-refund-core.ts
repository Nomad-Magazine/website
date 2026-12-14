export type RefundCancelResult =
  | { ok: true; refunded: boolean; canceled: boolean; subscriptionId: string; refundError?: string }
  | { ok: false; error: string; subscriptionId?: string; canceled?: boolean }

type InvoiceLike = {
  payment_intent?: string | { id?: string } | null
  charge?: string | { id?: string } | null
  status?: string | null
  amount_paid?: number | null
}

export type RefundTarget = { kind: 'payment_intent'; id: string } | { kind: 'charge'; id: string }

export type StripeCancelRefundClient = {
  subscriptions: {
    retrieve: (
      id: string,
      params?: { expand?: string[] },
    ) => Promise<{ status: string; latest_invoice?: string | InvoiceLike | null }>
    cancel: (id: string) => Promise<unknown>
  }
  refunds: {
    create: (params: { payment_intent?: string; charge?: string }) => Promise<unknown>
  }
}

/** Pure helper: only refund when there is a paid invoice/charge to reverse. */
export function resolveRefundTarget(invoice: InvoiceLike | null | undefined): RefundTarget | null {
  if (!invoice) return null
  const paid =
    invoice.status === 'paid' || (typeof invoice.amount_paid === 'number' && invoice.amount_paid > 0)
  if (!paid) return null
  if (typeof invoice.payment_intent === 'string' && invoice.payment_intent) {
    return { kind: 'payment_intent', id: invoice.payment_intent }
  }
  if (invoice.payment_intent && typeof invoice.payment_intent === 'object' && invoice.payment_intent.id) {
    return { kind: 'payment_intent', id: invoice.payment_intent.id }
  }
  if (typeof invoice.charge === 'string' && invoice.charge) {
    return { kind: 'charge', id: invoice.charge }
  }
  if (invoice.charge && typeof invoice.charge === 'object' && invoice.charge.id) {
    return { kind: 'charge', id: invoice.charge.id }
  }
  return null
}

/**
 * Cancel first, then refund only if a paid invoice/charge exists.
 * A refund failure never undoes a successful cancel.
 */
export async function cancelThenMaybeRefund(
  stripe: StripeCancelRefundClient,
  subscriptionId: string,
): Promise<RefundCancelResult> {
  let canceled = false
  let refunded = false
  let refundError: string | undefined
  let latestInvoice: InvoiceLike | null = null

  try {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
      expand: ['latest_invoice.payment_intent'],
    })
    const latest = subscription.latest_invoice
    if (latest && typeof latest !== 'string') {
      latestInvoice = latest
    }

    if (subscription.status !== 'canceled') {
      await stripe.subscriptions.cancel(subscriptionId)
    }
    canceled = true
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Stripe cancel failed.',
      subscriptionId,
      canceled: false,
    }
  }

  const target = resolveRefundTarget(latestInvoice)
  if (target) {
    try {
      if (target.kind === 'payment_intent') {
        await stripe.refunds.create({ payment_intent: target.id })
      } else {
        await stripe.refunds.create({ charge: target.id })
      }
      refunded = true
    } catch (error) {
      refundError = error instanceof Error ? error.message : 'Stripe refund failed.'
    }
  }

  return { ok: true, refunded, canceled, subscriptionId, refundError }
}
