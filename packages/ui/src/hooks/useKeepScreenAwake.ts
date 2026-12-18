import { spaceIdOfLocation } from '@/lib/locations/location';
import { canKeepScreenAwake } from '@/lib/platform';
import { useSpaceDirectoryStopped, useSpacesStore } from '@/lib/spaces/spaces-store';
import { useUIStore } from '@/stores/useUIStore';
import { hasActiveSubagent, useGlobalSessionStatusStore } from '@/sync/global-session-status';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useScreenWakeLock } from './useScreenWakeLock';

export const useKeepScreenAwake = (connected: boolean): void => {
  const mode = useUIStore((state) => state.mobileKeepScreenAwake);
  const sessionId = useSessionUIStore((state) => state.currentSessionId);
  const working = useGlobalSessionStatusStore((state) => (
    sessionId !== null && (state.activeSessionIds.has(sessionId) || hasActiveSubagent(sessionId, state.activeSessionIds))
  ));
  const directory = useSessionUIStore((state) => state.currentSessionDirectory);
  const spaceId = spaceIdOfLocation(directory);
  const spaceDown = useSpacesStore((state) => spaceId !== null && state.spaces.get(spaceId)?.state === 'stale');
  const spaceStopped = useSpaceDirectoryStopped(directory);
  const wanted = canKeepScreenAwake()
    && (mode === 'always' || (mode === 'working' && working && connected && !spaceDown && !spaceStopped));

  useScreenWakeLock(wanted);
};
