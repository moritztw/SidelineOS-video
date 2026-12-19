import { useEffect } from 'react';
import {
  definierePlugin,
  type PluginLaufzeitKontext,
  type PluginManifest,
  type UnterstuetzteSprache,
} from '@sidelineos/plugin-sdk';
import { Archive, Eye, Lock } from 'lucide-react';
import manifest from '../plugin.json';
import { ClubVideoManagementView } from './components/ClubVideoManagementView';
import { DashboardView } from './components/DashboardView';
import { EventVideoSlot } from './components/EventVideoSlot';
import { FilmRoomView } from './components/FilmRoomView';
import { PublicShareView } from './components/PublicShareView';
import { SmartPlaylistView } from './components/SmartPlaylistView';
import { SyncAndCutView } from './components/SyncAndCutView';
import { UploadPanel } from './components/UploadPanel';
import { VideoEntityEmbed } from './components/VideoEntityEmbed';
import { VideoSettingsPanel } from './components/VideoSettingsPanels';
import {
  VideoAnalysisProvider,
  useVideoAnalysis,
} from './context/VideoAnalysisContext';
import { erstelleVideoTranslator } from './i18n/woerterbuch';
import { istStaffOderAdminRolle } from './services/annotationVisibility';
import { ermittleAktivenScope } from './services/sharePermissions';

function VideoMainShell({ ctx }: { ctx: PluginLaufzeitKontext }) {
  const t = erstelleVideoTranslator(ctx.locale);
  const { ladeBasisDaten, oeffneReel, oeffneClip, aktivesReel, gewaehlteSaison, isZeroStorageDemo } =
    useVideoAnalysis();

  const aktiverScope = ermittleAktivenScope(ctx);
  const istUserScope = aktiverScope.type === 'user';
  const istStaffOderAdmin = istUserScope || istStaffOderAdminRolle(ctx.effectiveRole);
  const scopeLadeId =
    aktiverScope.type === 'space' ? aktiverScope.id : `user:${aktiverScope.id}`;

  useEffect(() => {
    void ladeBasisDaten(scopeLadeId, gewaehlteSaison, ctx.user.uuid);
  }, [scopeLadeId, gewaehlteSaison, ctx.user.uuid, ladeBasisDaten]);

  const [basisView, viewQuery = ''] = ctx.activeView.split('?');

  // entityRoutes Deep-Links (sideline://video/reel/<id> -> film-room?reelId=<id>, clip -> clipId=<id>)
  useEffect(() => {
    if (basisView !== 'film-room') return;
    const viewParams = new URLSearchParams(viewQuery);
    const windowParams =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const zielClipId = (viewParams.get('clipId') ?? windowParams?.get('clipId') ?? '').trim();
    if (zielClipId) {
      void oeffneClip(zielClipId);
      return;
    }
    const zielReelId = (viewParams.get('reelId') ?? windowParams?.get('reelId') ?? '').trim();
    if (zielReelId && aktivesReel?.id !== zielReelId) {
      void oeffneReel(zielReelId);
    }
  }, [basisView, viewQuery, aktivesReel?.id, oeffneReel, oeffneClip]);

  const istSpaceAdminAnsicht =
    basisView === 'space-library' || basisView === 'club-library';
  const darfHochladen = istStaffOderAdmin && !ctx.isReadOnly && !isZeroStorageDemo;
  const istGesperrt = ctx.space?.status === 'LOCKED';
  const istGast = ctx.effectiveRole === 'GUEST';

  return (
    <div className="sideline-video-root space-y-4">
      {ctx.isReadOnly && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-sl-border bg-sl-surface px-4 py-2.5 text-xs text-sl-muted"
        >
          {istGesperrt ? (
            <Lock className="h-4 w-4 shrink-0 text-sl-accent" aria-hidden="true" />
          ) : istGast ? (
            <Eye className="h-4 w-4 shrink-0 text-sl-accent" aria-hidden="true" />
          ) : (
            <Archive className="h-4 w-4 shrink-0 text-sl-accent" aria-hidden="true" />
          )}
          <span>
            {istGesperrt
              ? ctx.lockInfo?.ownerNode
                ? `${t('spaceLockedBanner')} (${ctx.lockInfo.ownerNode})`
                : t('spaceLockedBanner')
              : istGast
                ? t('guestReadOnlyBanner')
                : t('archivedReadOnlyBanner')}
          </span>
        </div>
      )}

      {istSpaceAdminAnsicht ? (
        <ClubVideoManagementView ctx={ctx} />
      ) : basisView === 'film-room' ? (
        <FilmRoomView ctx={ctx} />
      ) : basisView === 'sync-cut' && istStaffOderAdmin && !isZeroStorageDemo ? (
        <SyncAndCutView ctx={ctx} />
      ) : basisView === 'playlists' ? (
        <SmartPlaylistView ctx={ctx} />
      ) : basisView === 'upload' && darfHochladen ? (
        <UploadPanel ctx={ctx} inline />
      ) : (
        <DashboardView ctx={ctx} />
      )}

      {basisView !== 'upload' && darfHochladen && <UploadPanel ctx={ctx} />}
    </div>
  );
}

function HauptAnsicht({ ctx }: { ctx: PluginLaufzeitKontext }) {
  return (
    <VideoAnalysisProvider apiFetch={ctx.apiFetch}>
      <VideoMainShell ctx={ctx} />
    </VideoAnalysisProvider>
  );
}

function OeffentlicheAnsicht({ token, locale }: { token: string; locale: UnterstuetzteSprache }) {
  return (
    <div className="sideline-video-root">
      <PublicShareView token={token} locale={locale} />
    </div>
  );
}

const plugin = definierePlugin({
  manifest: manifest as unknown as PluginManifest,
  HauptAnsicht,
  OeffentlicheAnsicht,
  SettingsPanel: VideoSettingsPanel,
  EntitySlot: EventVideoSlot,
  EntityEmbed: VideoEntityEmbed,
});

export default plugin;
