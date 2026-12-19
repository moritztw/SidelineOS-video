declare module '*.sql' {
  const content: string;
  export default content;
}

declare module '@sidelineos/plugin-sdk' {
  import type { ComponentType, ReactNode } from 'react';

  export type UnterstuetzteSprache = 'de' | 'en';
  export type PluginId = string;

  export type SpaceKind =
    | 'club'
    | 'department'
    | 'team'
    | 'unit'
    | 'event'
    | 'group'
    | 'project';

  export type SpaceRolle = 'SPACE_ADMIN' | 'STAFF' | 'MEMBER' | 'GUEST';
  export type SpaceStatus = 'ACTIVE' | 'ARCHIVED' | 'LOCKED';
  export type SpaceVisibility = 'private' | 'org' | 'public';
  export type SpaceJoinPolicy = 'invite_only' | 'approval' | 'open';
  export type SpaceStorageMode = 'own' | 'inherit_parent';
  export type MitgliedschaftStatus = 'ACTIVE' | 'PENDING' | 'SUSPENDED';

  export type PrincipalRef =
    | `user:${string}`
    | `space:${string}`
    | `space-role:${string}:${SpaceRolle}`;

  export type GrantPermission = 'read' | 'comment' | 'write';

  export type ScopeTyp = 'user' | 'space';
  export type PluginScopeEbene = 'user' | 'space' | 'global';
  export type SettingsPanelZiel = 'account' | 'space' | 'system';

  export type PluginCatalogCategory =
    | 'core'
    | 'dev'
    | 'tactics'
    | 'creation'
    | 'organisation'
    | 'community'
    | 'data';

  export type PluginNavigationSection =
    | 'overview'
    | 'organisation'
    | 'tactics'
    | 'creation'
    | 'members'
    | 'community'
    | 'tools';

  export interface ActiveScope {
    type: ScopeTyp;
    id: string;
    spaceId?: string;
  }

  export type NotificationPrioritaet = 'info' | 'warning' | 'urgent';

  export const SIDELINE_SDK_VERSION: '3.0';
  export type PluginSdkVersion = typeof SIDELINE_SDK_VERSION;

  export interface SpeicherStatus {
    nodeId: string;
    istByoNode?: boolean;
    quotaBytes: number | null;
    usedBytes: number;
    softLimitPercent: number;
    auslastungProzent: number | null;
    softLimitErreicht: boolean;
    hardLimitErreicht: boolean;
  }

  export interface BenutzerKonto {
    uuid: string;
    benutzername: string;
    vollerName: string;
    email: string;
    istSysadmin: boolean;
    speicher?: SpeicherStatus;
    preferredLocale: UnterstuetzteSprache;
    preferredTheme?: string;
    actorUri?: string | null;
    homeInstance?: string | null;
    metadata: Record<string, unknown>;
    erstelltAm: string;
  }

  export interface SpaceKontext {
    id: string;
    parentSpaceId: string | null;
    rootSpaceId: string;
    depth: 0 | 1 | 2 | 3;
    slug: string;
    name: string;
    kind: SpaceKind;
    description: string;
    accentColor: string;
    visibility: SpaceVisibility;
    joinPolicy: SpaceJoinPolicy;
    memberListVisibility: 'members' | 'admins_only';
    status: SpaceStatus;
    lockOwnerNode?: string | null;
    lockExpiresAt?: string | null;
    inheritParentAdmins: boolean;
    storageMode: SpaceStorageMode;
    speicher: SpeicherStatus;
    /** Optionale Legacy-Felder für ältere Tests/Mocks; Core v0.3.0 liefert ausschließlich `speicher`. */
    storageNodeId?: string;
    storageQuotaBytes?: number | null;
    storageUsedBytes?: number;
    storageSoftLimitPercent?: number;
    legacyClubId?: string | null;
    legacyTeamId?: string | null;
    actorUri?: string | null;
    homeInstance?: string | null;
    metadata: Record<string, unknown>;
    createdBy?: string | null;
    createdAt: string;
  }

  export interface SpaceBreadcrumbEintrag {
    id: string;
    name: string;
    slug: string;
    kind: SpaceKind;
    depth: 0 | 1 | 2 | 3;
  }

  export interface MemberSpaceSummary {
    spaceId: string;
    parentSpaceId: string | null;
    rootSpaceId: string;
    depth: 0 | 1 | 2 | 3;
    slug: string;
    name: string;
    kind: SpaceKind;
    accentColor: string;
    status: SpaceStatus;
    effectiveRole: SpaceRolle;
    tags: string[];
  }

  export interface SpaceLockInfo {
    ownerNode: string;
    expiresAt: string | null;
  }

  export type SidelineCssToken =
    | '--sl-color-scheme'
    | '--sl-bg-canvas'
    | '--sl-bg-topbar'
    | '--sl-bg-surface'
    | '--sl-bg-elevated'
    | '--sl-border'
    | '--sl-border-strong'
    | '--sl-text-heading'
    | '--sl-text-primary'
    | '--sl-text-muted'
    | '--sl-text-subtle'
    | '--sl-accent'
    | '--sl-accent-hover'
    | '--sl-accent-contrast'
    | '--sl-danger'
    | '--sl-danger-text'
    | '--sl-success'
    | '--sl-success-text'
    | '--sl-warning-text';

  export interface PluginThemePreset {
    id: string;
    name: string;
    beschreibung?: string;
    colorScheme: 'dark' | 'light';
    tokens: Partial<Record<SidelineCssToken, string>>;
    overrideSpaceAccent?: boolean;
  }

  export type PluginIconName =
    | 'film'
    | 'book-open'
    | 'clipboard-check'
    | 'layers'
    | 'puzzle'
    | 'users'
    | 'hard-drive'
    | 'mail'
    | 'store'
    | 'git-branch'
    | 'shield'
    | 'calendar'
    | 'bar-chart-3'
    | 'activity'
    | 'share-2'
    | 'clock'
    | 'file-text'
    | 'globe';

  export type StandardPluginPermission =
    | 'db:plugin-schema'
    | 'storage:user-rw'
    | 'storage:space-rw'
    | 'notifications:send'
    | 'notifications:channel'
    | 'share:public-links'
    | 'grants:manage'
    | 'metrics:emit'
    | 'theme:presets'
    | 'ui:home-widget'
    | 'ui:profile-tab'
    | 'ui:entity-slot'
    | 'ui:entity-embed'
    | 'entities:data-export'
    | 'ui:account-panel'
    | 'ui:space-panel'
    | 'ui:system-panel';

  export type PrivilegiertePluginPermission =
    | 'storage:provider'
    | 'storage:driver'
    | 'core:org-manage'
    | 'core:users-manage'
    | 'core:plugins-manage'
    | 'core:storage-quota-manage'
    | 'core:storage-nodes-manage'
    | 'core:analytics-read'
    | 'core:space-lock'
    | 'public:routes'
    | 'dev:git-install';

  export type PluginPermission = StandardPluginPermission | PrivilegiertePluginPermission;

  export type PluginSurfaceTyp = 'app' | 'headless' | 'system';

  export interface PluginSidebarItem {
    id: string;
    label: string;
    routeSegment: string;
    requiredRoles?: SpaceRolle[];
    badgeKey?: string;
  }

  export interface PluginSidebarGroup {
    id: string;
    label: string;
    items: PluginSidebarItem[];
  }

  export interface PluginSettingsPanelDef {
    id: string;
    target: SettingsPanelZiel;
    group: string;
    label: string;
    routeSegment: string;
    requiredRoles?: SpaceRolle[];
  }

  export interface PluginNavigationManifest {
    surface: PluginSurfaceTyp;
    scopes: PluginScopeEbene[];
    section?: PluginNavigationSection;
    order?: number;
    sidebarGroups?: PluginSidebarGroup[];
    settingsPanels?: PluginSettingsPanelDef[];
    defaultSidebarCollapsed?: boolean;
  }

  export interface PluginEntityRouteDef {
    entityType: string;
    routeTemplate?: string;
    routeSegment?: string;
    paramKey?: string;
  }

  export type PluginEntitySlotRegion = 'badge' | 'header-action' | 'sidebar' | 'panel' | 'tab';

  export interface PluginEntitySlotDef {
    id: string;
    targetEntityType: string;
    label: string;
    labelEn?: string;
    order?: number;
    placement?: 'tab' | 'card';
    region?: PluginEntitySlotRegion;
  }

  export type EntityDisplayMode = 'chip' | 'card' | 'embed' | 'stage';
  export type EntityKind = 'item' | 'preset';
  export type EntityLinkRelation = 'attachment' | 'pin' | 'embed' | 'reference';
  export type EntityPresetSubjectMode = 'viewer' | 'space' | 'pin_creator' | 'member';

  export interface EntityQuickCreateDef {
    label: string;
    labelEn?: string;
    routeSegment: string;
  }

  export interface PluginEntityDef {
    type: string;
    presetId?: string;
    kind?: EntityKind;
    label: string;
    labelEn?: string;
    pluralLabel?: string;
    pluralLabelEn?: string;
    description?: string;
    icon?: PluginIconName;
    modes?: EntityDisplayMode[];
    scopes?: ScopeTyp[];
    pickerEnabled?: boolean;
    pinnableToHome?: boolean;
    defaultPinned?: boolean;
    defaultSpan?: 'half' | 'full';
    allowedSubjectModes?: EntityPresetSubjectMode[];
    defaultSubjectMode?: EntityPresetSubjectMode;
    quickCreate?: EntityQuickCreateDef;
    supportsLiveSync?: boolean;
    dataSchemas?: string[];
  }

  export interface EntityLinkConfig {
    subjectMode?: EntityPresetSubjectMode;
    subjectUserUuid?: string | null;
    subjectUserLabel?: string | null;
    span?: 'half' | 'full';
    titleOverride?: string | null;
    [key: string]: unknown;
  }

  export interface EntityLinkRecord {
    id: string;
    scopeType: ScopeTyp;
    scopeId: string;
    sourceUri: string;
    targetUri: string;
    relation: EntityLinkRelation;
    displayMode: EntityDisplayMode;
    sortOrder: number;
    config: EntityLinkConfig;
    originInstance?: string | null;
    createdBy: string;
    createdAt: string;
    updatedAt: string;
  }

  export interface ResolvedEntitySummary {
    uri: string;
    pluginId: PluginId;
    entityType: string;
    id: string;
    kind: EntityKind;
    accessible: boolean;
    title: string;
    subtitle?: string;
    badge?: string;
    icon?: PluginIconName;
    accentColor?: string;
    thumbnailUrl?: string;
    summaryFields?: Array<{ label: string; value: string }>;
    routeSegment?: string;
    supportedModes?: EntityDisplayMode[];
    updatedAt?: string;
    unavailableReason?: 'NOT_FOUND' | 'FORBIDDEN' | 'PLUGIN_DISABLED' | 'TIMEOUT';
  }

  export interface PickableEntityItem {
    uri: string;
    pluginId: PluginId;
    entityType: string;
    id: string;
    kind: EntityKind;
    title: string;
    subtitle?: string;
    badge?: string;
    icon?: PluginIconName;
    thumbnailUrl?: string;
    updatedAt?: string;
    spaceId?: string | null;
  }

  export interface EntityLiveSessionBridge<TState = Record<string, unknown>> {
    sessionId: string;
    role: 'presenter' | 'spectator';
    state: TState;
    onStateChange?: (patch: Partial<TState>) => void;
  }

  export interface RenderEntitySlotsOptions {
    entityType: string;
    entityUri: string;
    entityId?: string;
    entityTitle?: string;
    spaceId?: string | null;
    entityMeta?: Record<string, unknown>;
    placement?: 'tab' | 'card';
    region?: PluginEntitySlotRegion;
  }

  export interface OpenEntityPickerOptions {
    title?: string;
    allowedKinds?: EntityKind[];
    allowedTypes?: string[];
    requiredDataSchema?: string;
    spaceId?: string | null;
    onSelect: (item: PickableEntityItem) => void;
  }

  export interface RenderEntityOptions {
    uri: string;
    mode?: EntityDisplayMode;
    config?: EntityLinkConfig;
    liveSession?: EntityLiveSessionBridge;
    onOpenFull?: () => void;
  }

  export interface RenderEntityAttachmentsOptions {
    sourceUri: string;
    relation?: EntityLinkRelation;
    defaultDisplayMode?: EntityDisplayMode;
    allowedKinds?: EntityKind[];
    allowedTypes?: string[];
    spaceId?: string | null;
    editable?: boolean;
    title?: string;
    addButtonLabel?: string;
    emptyText?: string;
  }

  export interface PluginManifest {
    id: PluginId;
    name: string;
    kurzbeschreibung: string;
    version: string;
    sdkVersion: PluginSdkVersion;
    minCoreVersion: string;
    catalogCategory: PluginCatalogCategory;
    icon: PluginIconName;
    permissions: PluginPermission[];
    navigation: PluginNavigationManifest;
    storagePrefix?: string;
    repositoryUrl?: string;
    author?: string;
    themes?: PluginThemePreset[];
    entities?: PluginEntityDef[];
    entitySlots?: PluginEntitySlotDef[];
    entityRoutes?: PluginEntityRouteDef[];
  }

  // --- Storage-Ökosystem (SDK v3.0 Multi-Pool & 2-Ebenen-Migration) ---
  export interface StorageMultipartPartRef {
    partNumber: number;
    etag: string;
  }

  export interface StoragePresignUploadParams {
    objectPath: string;
    contentType?: string;
    fileSizeBytes?: number;
    sizeBytes?: number;
    targetNodeId?: string;
    entityUri?: string;
    expiresInSeconds?: number;
  }

  export interface StoragePresignDownloadParams {
    objectPath: string;
    expiresInSeconds?: number;
  }

  export type StoragePoolType = 'system' | 'byo' | 'inherited';
  export type StorageDriverNodeStatus = 'ACTIVE' | 'DRAINING' | 'READONLY';
  export type StorageNodeOwnerScope = 'system' | `space:${string}` | `user:${string}`;

  export interface ScopePoolSummary {
    nodeId: string;
    qualifiedNodeId: string;
    driverId: string | null;
    label: string;
    poolType: StoragePoolType;
    ownerScope: StorageNodeOwnerScope;
    status: StorageDriverNodeStatus;
    isDefault: boolean;
    isByo: boolean;
    inheritedFromSpaceId?: string | null;
  }

  export interface ObjectLocation {
    objectKey: string;
    nodeId: string;
    driverId?: string | null;
    poolType: StoragePoolType;
    ownerScope: StorageNodeOwnerScope;
    pluginId?: string | null;
    entityUri?: string | null;
    sizeBytes?: number | null;
    contentType?: string | null;
    etag?: string | null;
    updatedAt?: string;
  }

  export interface MigrateScopeObjectsParams {
    objectKeys?: string[];
    entityUri?: string;
    prefix?: string;
    targetNodeId: string;
    cleanupDelayMinutes?: number;
  }

  export interface MigrateScopeObjectsResult {
    jobId?: string;
    targetNodeId: string;
    migratedCount: number;
    skippedCount: number;
    failedCount: number;
    bytesMoved: number;
    cleanupScheduledAt?: string | null;
    errors?: Array<{ objectKey: string; message: string }>;
  }

  export interface CopyScopeObjectsItem {
    sourceKey: string;
    targetKey: string;
    entityUri?: string;
  }

  export interface CopyScopeObjectsParams {
    targetOwnerScope: `space:${string}` | `user:${string}`;
    targetNodeId?: string;
    items: CopyScopeObjectsItem[];
  }

  export interface CopyScopeObjectsResult {
    targetOwnerScope: `space:${string}` | `user:${string}`;
    targetNodeId: string;
    copiedCount: number;
    failedCount: number;
    bytesCopied: number;
    quotaAlreadyUpdated?: boolean;
    items: Array<{
      sourceKey: string;
      targetKey: string;
      sizeBytes: number;
      etag?: string;
      nodeId: string;
    }>;
    errors?: Array<{ sourceKey: string; targetKey: string; message: string }>;
  }

  export interface PluginStorageScope {
    readonly prefix: string;
    getSignedUploadUrl(
      params: StoragePresignUploadParams
    ): Promise<{ url: string; key: string; objectPath: string; expiresIn: number; nodeId: string }>;
    getSignedDownloadUrl(
      params: StoragePresignDownloadParams
    ): Promise<{ url: string; key: string; expiresIn: number }>;
    initiateMultipartUpload(params: {
      objectPath: string;
      contentType?: string;
      fileSizeBytes?: number;
      sizeBytes?: number;
      targetNodeId?: string;
      entityUri?: string;
    }): Promise<{ uploadId: string; key: string; maxFileSizeBytes: number; nodeId: string }>;
    getSignedMultipartPartUrl(params: {
      objectPath: string;
      uploadId: string;
      partNumber: number;
      expiresInSeconds?: number;
      targetNodeId?: string;
    }): Promise<{ url: string; key: string; partNumber: number; expiresIn: number }>;
    completeMultipartUpload(params: {
      objectPath: string;
      uploadId: string;
      parts: StorageMultipartPartRef[];
      targetNodeId?: string;
    }): Promise<{ key: string; etag?: string; location?: string }>;
    abortMultipartUpload(params: {
      objectPath: string;
      uploadId: string;
      targetNodeId?: string;
    }): Promise<void>;
    deleteObject(objectPath: string, estimatedBytes?: number): Promise<void>;
    listAvailablePools?: () => Promise<ScopePoolSummary[]>;
    getObjectLocations?: (params?: {
      objectKeys?: string[];
      entityUri?: string;
      prefix?: string;
    }) => Promise<ObjectLocation[]>;
    migrateObjects?: (params: MigrateScopeObjectsParams) => Promise<MigrateScopeObjectsResult>;
    copyObjectsToScope?: (params: CopyScopeObjectsParams) => Promise<CopyScopeObjectsResult>;
  }

  // --- Principal-Grants (SDK v3.0) ---
  export interface ResourceGrantRecord {
    id: string;
    pluginId: PluginId;
    resourceType: string;
    resourceId: string;
    ownerPrincipal: PrincipalRef;
    granteePrincipal: PrincipalRef;
    permission: GrantPermission;
    grantedBy: string | null;
    expiresAt: string | null;
    createdAt: string;
  }

  export interface PluginGrantsScope {
    grant(input: {
      resourceType: string;
      resourceId: string;
      grantee: PrincipalRef;
      permission?: GrantPermission;
      expiresAt?: string | null;
    }): Promise<ResourceGrantRecord>;
    revoke(input: {
      resourceType: string;
      resourceId: string;
      grantee: PrincipalRef;
    }): Promise<boolean>;
    listForResource(resourceType: string, resourceId: string): Promise<ResourceGrantRecord[]>;
    listAccessibleForCurrentUser(resourceType?: string): Promise<ResourceGrantRecord[]>;
    canCurrentUserAccess(
      resourceType: string,
      resourceId: string,
      minPermission?: GrantPermission
    ): Promise<boolean>;
  }

  // --- DSGVO-Analytics-Metriken (SDK v3.0) ---
  export interface PluginMetricsScope {
    increment(metricKey: string, amount?: number): Promise<void>;
  }

  // --- Benachrichtigungen ---
  export interface NotificationPayload {
    eventType: string;
    title: string;
    message: string;
    linkPath?: string;
    priority?: NotificationPrioritaet;
    recipientUserUuids?: string[];
    channels?: string[];
    metadata?: Record<string, unknown>;
  }

  export interface PluginNotificationScope {
    send(payload: NotificationPayload): Promise<{
      notificationIds: string[];
      recipientCount: number;
    }>;
  }

  // --- Globale Suche (⌘K) ---
  export interface PluginSearchResultItem {
    id: string;
    entityType: string;
    title: string;
    subtitle?: string;
    uri: string;
    spaceId?: string | null;
    badge?: string;
  }

  // --- Frontend Laufzeit-Kontext ---
  export interface PluginLaufzeitKontext {
    pluginId: PluginId;
    activeScope: ActiveScope;
    space: SpaceKontext | null;
    spaceBreadcrumbs: SpaceBreadcrumbEintrag[];
    effectiveRole: SpaceRolle | null;
    userTags: string[];
    memberSpaces: readonly MemberSpaceSummary[];
    isReadOnly: boolean;
    lockInfo?: SpaceLockInfo | null;
    user: BenutzerKonto;
    activeView: string;
    navigateToView: (routeSegment: string) => void;
    navigateToUri?: (sidelineUri: string) => boolean;
    renderEntitySlots?: (options: RenderEntitySlotsOptions) => ReactNode;
    openEntityPicker?: (options: OpenEntityPickerOptions) => void;
    renderEntity?: (options: RenderEntityOptions) => ReactNode;
    renderEntityAttachments?: (options: RenderEntityAttachmentsOptions) => ReactNode;
    locale: UnterstuetzteSprache;
    apiBaseUrl: string;
    apiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
  }

  export interface PluginAnsichtProps {
    ctx: PluginLaufzeitKontext;
  }

  export interface PluginEntitySlotProps {
    slotId: string;
    entityType: string;
    entityUri: string;
    entityId?: string;
    entityTitle?: string;
    spaceId?: string | null;
    entityMeta?: Record<string, unknown>;
    ctx: PluginLaufzeitKontext;
  }

  export interface PluginEntityEmbedProps {
    uri: string;
    entityType: string;
    entityId: string;
    kind: EntityKind;
    mode: EntityDisplayMode;
    config?: EntityLinkConfig;
    resolved?: ResolvedEntitySummary | null;
    subjectMode?: EntityPresetSubjectMode;
    subjectUserUuid?: string | null;
    liveSession?: EntityLiveSessionBridge;
    ctx: PluginLaufzeitKontext;
    onOpenFull?: () => void;
  }

  export interface PluginSettingsPanelProps {
    panelId: string;
    target: SettingsPanelZiel;
    space: SpaceKontext | null;
    user: BenutzerKonto;
    locale: UnterstuetzteSprache;
    apiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
    onContextRefresh: () => Promise<void>;
  }

  export interface SidelinePlugin {
    manifest: PluginManifest;
    HauptAnsicht?: ComponentType<PluginAnsichtProps>;
    OeffentlicheAnsicht?: ComponentType<{ token: string; locale: UnterstuetzteSprache }>;
    EntitySlot?: ComponentType<PluginEntitySlotProps>;
    EntityEmbed?: ComponentType<PluginEntityEmbedProps>;
    SettingsPanel?: ComponentType<PluginSettingsPanelProps>;
  }

  // --- Backend Kontext ---
  export interface PluginSqlMigration {
    name: string;
    sql: string;
  }

  export interface PluginDbScope {
    readonly schemaName: string;
    query<T = Record<string, unknown>>(
      sql: string,
      params?: unknown[]
    ): Promise<{ rows: T[]; rowCount: number }>;
  }

  export interface PluginBackendAnfrage {
    method: string;
    path: string;
    scope: 'user' | 'space' | 'system';
    params: Record<string, string>;
    query: Record<string, unknown>;
    body: unknown;
  }

  export interface PluginBackendAntwort {
    status: number;
    body: unknown;
  }

  export interface PluginBackendKontext {
    pluginId: PluginId;
    manifest: PluginManifest;
    db: PluginDbScope;
    storage?: PluginStorageScope;
    grants?: PluginGrantsScope;
    metrics?: PluginMetricsScope;
    notifications?: PluginNotificationScope;
    user: BenutzerKonto;
    locale: UnterstuetzteSprache;
    activeScope: ActiveScope;
    space: SpaceKontext | null;
    spaceBreadcrumbs?: SpaceBreadcrumbEintrag[];
    effectiveRole: SpaceRolle | null;
    userTags: string[];
    memberSpaces: readonly MemberSpaceSummary[];
    isReadOnly: boolean;
    lockInfo?: SpaceLockInfo | null;
    hasPermission(permission: PluginPermission): boolean;
    hasApprovedCapability(capability: PrivilegiertePluginPermission): boolean;
  }

  export interface PluginPublicKontext {
    pluginId: PluginId;
    manifest: PluginManifest;
    getSignedDownloadUrlForSpace?: (params: {
      spaceId: string;
      objectPath: string;
      expiresInSeconds?: number;
    }) => Promise<{ url: string; key: string; expiresIn: number }>;
    getSignedDownloadUrlForUser?: (params: {
      userUuid: string;
      objectPath: string;
      expiresInSeconds?: number;
    }) => Promise<{ url: string; key: string; expiresIn: number }>;
  }

  export interface EntityHookKontext {
    pluginId: PluginId;
    manifest: PluginManifest;
    db: PluginDbScope;
    user: BenutzerKonto;
    activeScope: ActiveScope;
    space: SpaceKontext | null;
    effectiveRole: SpaceRolle | null;
    userTags: string[];
    memberSpaces: readonly MemberSpaceSummary[];
    grants?: PluginGrantsScope;
  }

  export interface ResolveEntityRequestItem {
    uri: string;
    entityType: string;
    id: string;
    config?: EntityLinkConfig;
    subjectMode?: EntityPresetSubjectMode;
    subjectUserUuid?: string | null;
  }

  export interface SidelineBackendPlugin {
    manifest: PluginManifest;
    migrations?: readonly PluginSqlMigration[];
    handleRequest?: (
      req: PluginBackendAnfrage,
      ctx: PluginBackendKontext
    ) => Promise<PluginBackendAntwort>;
    handlePublicRequest?: (
      req: Omit<PluginBackendAnfrage, 'params' | 'scope'>,
      db: PluginDbScope,
      publicCtx: PluginPublicKontext
    ) => Promise<PluginBackendAntwort>;
    searchEntities?: (
      query: string,
      ctx: {
        pluginId: PluginId;
        manifest: PluginManifest;
        db: PluginDbScope;
        user: BenutzerKonto;
        activeScope: ActiveScope;
        space: SpaceKontext | null;
        memberSpaces: readonly MemberSpaceSummary[];
        grants?: PluginGrantsScope;
      }
    ) => Promise<readonly PluginSearchResultItem[]>;
    listPickableEntities?: (
      params: {
        query: string;
        entityType?: string;
        limit: number;
      },
      ctx: EntityHookKontext
    ) => Promise<readonly PickableEntityItem[]>;
    resolveEntities?: (
      params: {
        requests: readonly ResolveEntityRequestItem[];
      },
      ctx: EntityHookKontext
    ) => Promise<readonly ResolvedEntitySummary[]>;
    exportEntityData?: (
      params: {
        uri: string;
        entityType: string;
        id: string;
        schema: string;
      },
      ctx: EntityHookKontext
    ) => Promise<unknown>;
  }

  export function definierePlugin(plugin: SidelinePlugin): SidelinePlugin;
  export function definiereBackendPlugin(plugin: SidelineBackendPlugin): SidelineBackendPlugin;
}
