import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-openfda-drug-labels";
const VERSION = "0.1.0";
const SUBJECT_KIND = "openfda.drug_label";
const DEFAULT_API_URL = "https://api.fda.gov";
const DEFAULT_SEARCH = "openfda.brand_name:Advil";

interface Config {
  apiUrl: string;
  search: string;
  localQuery?: string;
  localDrug?: string;
  localManufacturer?: string;
  limit: number;
}

interface OpenFdaLabelFields {
  brand_name?: string[];
  generic_name?: string[];
  manufacturer_name?: string[];
  substance_name?: string[];
  product_type?: string[];
  route?: string[];
  pharm_class_epc?: string[];
  spl_id?: string[];
  spl_set_id?: string[];
  package_ndc?: string[];
  product_ndc?: string[];
}

interface OpenFdaDrugLabel {
  id?: string;
  set_id?: string;
  effective_time?: string;
  version?: string;
  openfda?: OpenFdaLabelFields;
  purpose?: string[];
  indications_and_usage?: string[];
  warnings?: string[];
  do_not_use?: string[];
  ask_doctor?: string[];
  ask_doctor_or_pharmacist?: string[];
  stop_use?: string[];
  dosage_and_administration?: string[];
  active_ingredient?: string[];
  inactive_ingredient?: string[];
}

interface OpenFdaResponse {
  meta?: { last_updated?: string; results?: { total?: number; limit?: number; skip?: number } };
  results?: OpenFdaDrugLabel[];
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).replace(/\/+$/, "");
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function readConfig(): Config {
  return {
    apiUrl: normalizeBaseUrl(optionalEnv("OPENFDA_DRUG_LABELS_API_URL"), DEFAULT_API_URL),
    search: optionalEnv("OPENFDA_DRUG_LABELS_SEARCH") ?? DEFAULT_SEARCH,
    localQuery: optionalEnv("OPENFDA_DRUG_LABELS_LOCAL_QUERY"),
    localDrug: optionalEnv("OPENFDA_DRUG_LABELS_DRUG"),
    localManufacturer: optionalEnv("OPENFDA_DRUG_LABELS_MANUFACTURER"),
    limit: readPositiveInt(optionalEnv("OPENFDA_DRUG_LABELS_LIMIT"), 50, 1000),
  };
}

function encodePart(value: string): string {
  return encodeURIComponent(value);
}

function decodePart(value: string): string {
  return decodeURIComponent(value);
}

function quoteSearchValue(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function labelSubjectId(labelId: string): string {
  return `${SUBJECT_KIND}:${encodePart(labelId)}`;
}

function parseLabelSubjectId(id: string): string {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const labelId = decodePart(raw).trim();
  if (!labelId) throw new Error(`expected id '${SUBJECT_KIND}:<label-id>', got '${id}'`);
  return labelId;
}

function labelIdFromRecord(label: OpenFdaDrugLabel): string {
  return label.id ?? label.set_id ?? "";
}

function compact(values: Array<string | undefined>): string[] {
  return values.filter((value): value is string => Boolean(value));
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function drugNamesFromLabel(label: OpenFdaDrugLabel): string[] {
  return unique(
    compact([
      ...(label.openfda?.brand_name ?? []),
      ...(label.openfda?.generic_name ?? []),
      ...(label.openfda?.substance_name ?? []),
      ...(label.active_ingredient ?? []),
    ]),
  );
}

function manufacturersFromLabel(label: OpenFdaDrugLabel): string[] {
  return unique(label.openfda?.manufacturer_name ?? []);
}

function firstText(values: string[] | undefined): string | undefined {
  return values?.find((value) => value.trim().length > 0);
}

function trimSummary(value: string | undefined, max = 240): string | undefined {
  if (!value) return undefined;
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, max - 1).trim()}...`;
}

function parseOpenFdaDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (/^\d{8}$/.test(value)) {
    const year = value.slice(0, 4);
    const month = value.slice(4, 6);
    const day = value.slice(6, 8);
    return new Date(`${year}-${month}-${day}T00:00:00.000Z`).toISOString();
  }
  const millis = Date.parse(value);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : undefined;
}

function nativeStatus(label: OpenFdaDrugLabel): string {
  const productTypes = (label.openfda?.product_type ?? []).join(" ").toLowerCase();
  if (productTypes.includes("otc")) return "otc";
  if (productTypes.includes("prescription")) return "prescription";
  return "unknown";
}

function statusFromRecord(_label: OpenFdaDrugLabel): SubjectStatus {
  return "done";
}

function priorityFromRecord(label: OpenFdaDrugLabel): number {
  if ((label.do_not_use ?? []).length > 0) return 1;
  if ((label.warnings ?? []).length > 0 || (label.stop_use ?? []).length > 0) return 2;
  return 3;
}

function labelsFromRecord(config: Config, label: OpenFdaDrugLabel): string[] {
  const labels = new Set<string>(["openfda", "drug-label", nativeStatus(label), `search:${config.search}`]);
  if (label.effective_time?.length === 8) labels.add(`effective_year:${label.effective_time.slice(0, 4)}`);
  for (const productType of (label.openfda?.product_type ?? []).slice(0, 3)) labels.add(`product_type:${productType}`);
  for (const route of (label.openfda?.route ?? []).slice(0, 3)) labels.add(`route:${route}`);
  for (const drug of drugNamesFromLabel(label).slice(0, 5)) labels.add(`drug:${drug}`);
  for (const manufacturer of manufacturersFromLabel(label).slice(0, 3)) labels.add(`manufacturer:${manufacturer}`);
  return [...labels];
}

function subjectFromRecord(config: Config, label: OpenFdaDrugLabel, fetchedAt = new Date().toISOString()): Subject {
  const id = labelIdFromRecord(label);
  const brand = firstText(label.openfda?.brand_name);
  const generic = firstText(label.openfda?.generic_name);
  const title = brand && generic && brand.toLowerCase() !== generic.toLowerCase() ? `${brand} (${generic}) label` : `${brand ?? generic ?? "Drug"} label`;
  const effectiveAt = parseOpenFdaDate(label.effective_time) ?? fetchedAt;
  const description =
    trimSummary(firstText(label.purpose) ?? firstText(label.indications_and_usage) ?? firstText(label.warnings)) ??
    `openFDA drug product label ${id}`;
  return {
    id: labelSubjectId(id),
    kind: SUBJECT_KIND,
    title,
    description,
    status: statusFromRecord(label),
    created_at: effectiveAt,
    updated_at: effectiveAt,
    labels: labelsFromRecord(config, label),
    assignee: manufacturersFromLabel(label)[0],
    url: id ? `https://api.fda.gov/drug/label.json?search=id:${encodePart(quoteSearchValue(id))}` : undefined,
    native_status: nativeStatus(label),
    priority: priorityFromRecord(label),
    custom: {
      id,
      set_id: label.set_id,
      effective_time: label.effective_time,
      version: label.version,
      brand_names: label.openfda?.brand_name ?? [],
      generic_names: label.openfda?.generic_name ?? [],
      manufacturer_names: label.openfda?.manufacturer_name ?? [],
      substance_names: label.openfda?.substance_name ?? [],
      product_type: label.openfda?.product_type ?? [],
      route: label.openfda?.route ?? [],
      pharm_class_epc: label.openfda?.pharm_class_epc ?? [],
      spl_id: label.openfda?.spl_id ?? [],
      spl_set_id: label.openfda?.spl_set_id ?? [],
      package_ndc: label.openfda?.package_ndc ?? [],
      product_ndc: label.openfda?.product_ndc ?? [],
      purpose: label.purpose ?? [],
      indications_and_usage: label.indications_and_usage ?? [],
      warnings: label.warnings ?? [],
      dosage_and_administration: label.dosage_and_administration ?? [],
      active_ingredient: label.active_ingredient ?? [],
      inactive_ingredient: label.inactive_ingredient ?? [],
      raw: label,
    },
  };
}

function includesAny(values: string[], needle: string): boolean {
  return values.some((value) => value.toLowerCase().includes(needle));
}

function matchesConfiguredFilters(config: Config, label: OpenFdaDrugLabel): boolean {
  if (config.localDrug && !includesAny(drugNamesFromLabel(label), config.localDrug.toLowerCase())) return false;
  if (config.localManufacturer && !includesAny(manufacturersFromLabel(label), config.localManufacturer.toLowerCase())) return false;
  if (!config.localQuery) return true;
  const needle = config.localQuery.toLowerCase();
  const haystack = [
    labelIdFromRecord(label),
    label.set_id,
    nativeStatus(label),
    ...drugNamesFromLabel(label),
    ...manufacturersFromLabel(label),
    ...(label.openfda?.product_type ?? []),
    ...(label.openfda?.route ?? []),
    ...(label.purpose ?? []),
    ...(label.indications_and_usage ?? []),
    ...(label.warnings ?? []),
    ...(label.active_ingredient ?? []),
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, label: OpenFdaDrugLabel, params: SubjectListParams): boolean {
  if (!labelIdFromRecord(label) || !matchesConfiguredFilters(config, label)) return false;
  const subject = subjectFromRecord(config, label);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((labelName) => labels.has(labelName))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((labelName) => labels.has(labelName))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

class OpenFdaDrugLabelsClient {
  constructor(private readonly config: Config) {}

  async requestJson<T>(path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
    const url = new URL(`${this.config.apiUrl}${path}`);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME}; mailto:opensource@launchapp.dev)`,
      },
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`openFDA API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as T;
  }

  async list(): Promise<OpenFdaDrugLabel[]> {
    const response = await this.requestJson<OpenFdaResponse>("/drug/label.json", {
      search: this.config.search,
      limit: this.config.limit,
    });
    return response.results ?? [];
  }

  async get(labelId: string): Promise<OpenFdaDrugLabel> {
    const response = await this.requestJson<OpenFdaResponse>("/drug/label.json", {
      search: `id:${quoteSearchValue(labelId)}`,
      limit: 1,
    });
    const label = response.results?.[0];
    if (!label) throw new Error(`openFDA drug label not found: ${labelId}`);
    return label;
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: OpenFdaDrugLabelsClient; config: Config } | null = null;
  const runtime = (): { client: OpenFdaDrugLabelsClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new OpenFdaDrugLabelsClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const records = await client.list();
      return {
        subjects: records.filter((record) => matchesFilters(config, record, params)).map((record) => subjectFromRecord(config, record)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      return subjectFromRecord(config, await client.get(parseLabelSubjectId(params.id)));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["otc", "prescription", "unknown"],
        status_dispatch_hints: [{ native_status: "otc", status: "done" }, { native_status: "prescription", status: "done" }],
        custom_fields: [
          "id",
          "set_id",
          "effective_time",
          "version",
          "brand_names",
          "generic_names",
          "manufacturer_names",
          "substance_names",
          "product_type",
          "route",
          "pharm_class_epc",
          "spl_id",
          "spl_set_id",
          "package_ndc",
          "product_ndc",
          "purpose",
          "indications_and_usage",
          "warnings",
          "dosage_and_administration",
          "active_ingredient",
          "inactive_ingredient",
          "raw",
        ],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  OpenFdaDrugLabelsClient,
  drugNamesFromLabel,
  labelIdFromRecord,
  labelSubjectId,
  labelsFromRecord,
  manufacturersFromLabel,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  parseLabelSubjectId,
  parseOpenFdaDate,
  priorityFromRecord,
  quoteSearchValue,
  statusFromRecord,
  subjectFromRecord,
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "openFDA drug product label subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "OPENFDA_DRUG_LABELS_SEARCH", description: `Optional openFDA drug label search expression. Defaults to ${DEFAULT_SEARCH}.`, required: false },
    { name: "OPENFDA_DRUG_LABELS_DRUG", description: "Optional local drug-name filter applied after fetch.", required: false },
    { name: "OPENFDA_DRUG_LABELS_MANUFACTURER", description: "Optional local manufacturer-name filter applied after fetch.", required: false },
    { name: "OPENFDA_DRUG_LABELS_API_URL", description: `Optional openFDA API base URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "OPENFDA_DRUG_LABELS_LOCAL_QUERY", description: "Optional local text query applied to drug labels after fetch.", required: false },
    { name: "OPENFDA_DRUG_LABELS_LIMIT", description: "Optional maximum label count from 1 to 1000. Defaults to 50.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
