import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';

/**
 * Sole browser subscription to the `fleet_upgrade_signals` doorbell. Returns its cleanup.
 *
 * The table is readable by signed-in users only, so the session token must be on the socket before
 * joining. `setAuth()` without an argument keeps following the session when the token is renewed.
 * SUBSCRIBED only means the channel joined; the `system` message says whether changes will arrive.
 */
export function subscribeFleetUpgradeSignals(
  supabase: SupabaseClient,
  handlers: {
    onLiveChange: (live: boolean) => void;
    /** A signal arrived, or the subscription (re)started and may have missed one. */
    onSignal: () => void;
  },
): () => void {
  let stopped = false;
  let channel: RealtimeChannel | null = null;

  const start = async () => {
    await supabase.realtime.setAuth();
    if (stopped) return;
    channel = supabase
      .channel('ops-fleet-upgrade-signals')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'fleet_upgrade_signals', filter: 'id=eq.1' },
        () => {
          if (!stopped) handlers.onSignal();
        },
      )
      .on('system', {}, (payload: { extension?: string; status?: string }) => {
        if (stopped || payload.extension !== 'postgres_changes') return;
        const live = payload.status === 'ok';
        handlers.onLiveChange(live);
        if (live) handlers.onSignal();
      })
      .subscribe((status) => {
        if (!stopped && status !== 'SUBSCRIBED') handlers.onLiveChange(false);
      });
  };
  void start();

  return () => {
    stopped = true;
    if (channel) void supabase.removeChannel(channel);
  };
}
