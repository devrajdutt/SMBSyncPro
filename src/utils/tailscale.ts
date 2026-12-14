import { SyncJob, SyncSettings } from '../types/sync';

export interface TailscalePolicy {
  connectBeforeSync: boolean;
  disconnectAfterSync: boolean;
  onlyDisconnectIfStartedByApp: boolean;
}

export interface TailscaleConnectionOutcome {
  connectedByApp: boolean;
  alreadyActive: boolean;
}

/**
 * Checks whether a host string looks like a Tailscale IPv4 CGNAT (100.64.0.0/10),
 * Tailscale IPv6 ULA (fd7a:115c:a1e0::/48), or MagicDNS (.ts.net) hostname.
 */
export function isTailscaleAddress(host?: string): boolean {
  const trimmed = (host || '').trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed.endsWith('.ts.net')) return true;
  if (trimmed.startsWith('fd7a:115c:a1e0:')) return true;

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(trimmed);
  if (!ipv4Match) return false;
  const b0 = Number(ipv4Match[1]);
  const b1 = Number(ipv4Match[2]);
  const b2 = Number(ipv4Match[3]);
  const b3 = Number(ipv4Match[4]);
  if (
    [b0, b1, b2, b3].some((n) => !Number.isInteger(n) || n < 0 || n > 255)
  ) {
    return false;
  }
  return b0 === 100 && b1 >= 64 && b1 <= 127;
}

export function resolveTailscalePolicy(
  settings: Pick<
    SyncSettings,
    | 'autoConnectTailscale'
    | 'autoDisconnectTailscale'
    | 'tailscaleDisconnectOnlyIfStartedByApp'
  >,
  jobTailscaleMode?: SyncJob['tailscaleMode']
): TailscalePolicy {
  const onlyIfStarted =
    settings.tailscaleDisconnectOnlyIfStartedByApp !== false;

  switch (jobTailscaleMode) {
    case 'connect_and_disconnect':
      return {
        connectBeforeSync: true,
        disconnectAfterSync: true,
        onlyDisconnectIfStartedByApp: onlyIfStarted,
      };
    case 'connect_only':
      return {
        connectBeforeSync: true,
        disconnectAfterSync: false,
        onlyDisconnectIfStartedByApp: onlyIfStarted,
      };
    case 'off':
      return {
        connectBeforeSync: false,
        disconnectAfterSync: false,
        onlyDisconnectIfStartedByApp: onlyIfStarted,
      };
    case 'inherit':
    default:
      return {
        connectBeforeSync: Boolean(settings.autoConnectTailscale),
        disconnectAfterSync: Boolean(settings.autoDisconnectTailscale),
        onlyDisconnectIfStartedByApp: onlyIfStarted,
      };
  }
}

export function shouldDisconnectTailscaleAfterSync(
  policy: TailscalePolicy,
  outcome: TailscaleConnectionOutcome
): boolean {
  if (!policy.disconnectAfterSync) return false;
  if (policy.onlyDisconnectIfStartedByApp) {
    return outcome.connectedByApp && !outcome.alreadyActive;
  }
  return outcome.connectedByApp || outcome.alreadyActive;
}
