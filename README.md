# animus-subject-openfda-drug-labels

Animus subject backend for openFDA drug product label records.

The plugin queries the openFDA drug label endpoint, maps product labels into Animus subjects, and supports local filtering by status, assignee, labels, and update time.

## Configuration

All settings are optional.

| Environment variable | Description |
| --- | --- |
| `OPENFDA_DRUG_LABELS_SEARCH` | openFDA drug label search expression. Defaults to `openfda.brand_name:Advil`. |
| `OPENFDA_DRUG_LABELS_DRUG` | Local drug-name filter applied after fetch. |
| `OPENFDA_DRUG_LABELS_MANUFACTURER` | Local manufacturer-name filter applied after fetch. |
| `OPENFDA_DRUG_LABELS_API_URL` | API base URL. Defaults to `https://api.fda.gov`. |
| `OPENFDA_DRUG_LABELS_LOCAL_QUERY` | Local text query applied after fetch. |
| `OPENFDA_DRUG_LABELS_LIMIT` | Maximum labels to fetch, 1-1000. Defaults to `50`. |

## Development

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run manifest
```

## Install

```bash
animus plugin install launchapp-dev/animus-subject-openfda-drug-labels
```
