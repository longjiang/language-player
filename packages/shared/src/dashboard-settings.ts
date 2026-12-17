/**
 * Dashboard widget visibility (SPEC-146 § Settings and persistence).
 *
 * The preference is one global map of widget-id → boolean, stored as the
 * additive `dashboard` section of SettingsV2. A missing id means the default
 * (on), so blobs written before the dashboard existed load with every widget
 * visible. Unknown ids are preserved: a newer client may have switched on a
 * widget this build has never heard of, and saving an unrelated setting must
 * not throw that choice away.
 *
 * Per-widget timestamps are an additive conflict-resolution aid. The settings
 * blob as a whole still uses last-write-wins, but a stale blob from another
 * device can carry a newer top-level timestamp (because it changed a theme or
 * review limit) while still holding an older dashboard map. Merging widgets by
 * their own timestamp keeps the switch that was made most recently instead of
 * letting an unrelated write erase it.
 */

export interface DashboardSettings {
  /** Widget id → explicit on/off value. Missing = default on. */
  widgets: Record<string, boolean>;
  /** Widget id → ISO timestamp of its latest switch change. */
  updatedAt: Record<string, string>;
}

export const DASHBOARD_SETTINGS_DEFAULTS: DashboardSettings = {
  widgets: {},
  updatedAt: {},
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Read a stored/cloud dashboard section defensively. Unknown widget ids and
 * false values are kept; invalid field types are dropped rather than trusted.
 */
export function normalizeDashboardSettings(raw: unknown): DashboardSettings {
  const source = isRecord(raw) ? raw : {};
  const widgets: Record<string, boolean> = {};
  const updatedAt: Record<string, string> = {};

  if (isRecord(source.widgets)) {
    for (const [id, value] of Object.entries(source.widgets)) {
      if (typeof value === 'boolean') widgets[id] = value;
    }
  }
  if (isRecord(source.updatedAt)) {
    for (const [id, value] of Object.entries(source.updatedAt)) {
      if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) {
        updatedAt[id] = value;
      }
    }
  }

  return { widgets, updatedAt };
}

/** True unless this widget was explicitly switched off. Missing = default on. */
export function isDashboardWidgetEnabled(
  settings: DashboardSettings | null | undefined,
  id: string,
): boolean {
  return settings?.widgets?.[id] !== false;
}

/** Record one switch change with its own timestamp. Returns a fresh object. */
export function setDashboardWidgetPreference(
  settings: DashboardSettings | null | undefined,
  id: string,
  enabled: boolean,
  timestamp: string = new Date().toISOString(),
): DashboardSettings {
  const current = normalizeDashboardSettings(settings);
  return {
    widgets: { ...current.widgets, [id]: enabled },
    updatedAt: { ...current.updatedAt, [id]: timestamp },
  };
}

/**
 * Merge two dashboard maps widget by widget.
 *
 * Rules:
 * - a widget present in only one map is kept (a stale blob never drops it);
 * - when both sides carry a timestamp, the later timestamp wins;
 * - a timestamped choice beats an untimestamped one;
 * - with no timestamps on either side, the incoming/remote value wins.
 *
 * `local` is this device's current map and `remote` is the incoming blob.
 */
export function mergeDashboardSettings(
  local: DashboardSettings | null | undefined,
  remote: DashboardSettings | null | undefined,
): DashboardSettings {
  const a = normalizeDashboardSettings(local);
  const b = normalizeDashboardSettings(remote);
  const ids = new Set([...Object.keys(a.widgets), ...Object.keys(b.widgets)]);
  const widgets: Record<string, boolean> = {};
  const updatedAt: Record<string, string> = {};

  for (const id of ids) {
    const av = a.widgets[id];
    const bv = b.widgets[id];
    const at = a.updatedAt[id];
    const bt = b.updatedAt[id];

    if (av === undefined) {
      widgets[id] = bv as boolean;
    } else if (bv === undefined) {
      widgets[id] = av;
    } else if (at && bt) {
      widgets[id] = at > bt ? av : bv;
    } else if (at) {
      widgets[id] = av;
    } else {
      widgets[id] = bv;
    }

    // Keep the newest timestamp even when the winning value came from a blob
    // that did not carry one itself.
    if (at && bt) updatedAt[id] = at > bt ? at : bt;
    else if (at) updatedAt[id] = at;
    else if (bt) updatedAt[id] = bt;
  }

  return { widgets, updatedAt };
}
