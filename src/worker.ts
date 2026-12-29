import { handle } from '@astrojs/cloudflare/handler'

/**
 * Custom Worker entry so Cloudflare cron can run the unpaid publish-fee recovery sweep.
 * `wrangler.jsonc` sets `main` here and `triggers.crons` hourly.
 */
export default {
  fetch: handle,
  async scheduled(
    _controller: ScheduledController,
    _env: unknown,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      (async () => {
        const { runPublishFeeRecoverySweep } = await import(
          './utils/directory-publish-fee-recovery-send'
        )
        await runPublishFeeRecoverySweep()
      })().catch((error) => {
        console.error('[publish-fee-recovery] scheduled sweep failed', error)
      }),
    )
  },
}
