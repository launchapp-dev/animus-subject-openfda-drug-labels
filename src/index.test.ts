import { describe, expect, it } from "vitest";
import {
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
} from "./index";

const config = {
  apiUrl: "https://api.fda.gov",
  search: "openfda.brand_name:Advil",
  limit: 50,
};

const label = {
  id: "31c6ac1a-2f97-47b0-8f6b-0c6dd705b5fe",
  set_id: "45c4bf54-5f3c-4e37-a40a-8e4ba5d1f25f",
  effective_time: "20250101",
  version: "12",
  openfda: {
    brand_name: ["ADVIL"],
    generic_name: ["IBUPROFEN"],
    manufacturer_name: ["Haleon US Holdings LLC"],
    substance_name: ["IBUPROFEN"],
    product_type: ["HUMAN OTC DRUG"],
    route: ["ORAL"],
    pharm_class_epc: ["Nonsteroidal Anti-inflammatory Drug [EPC]"],
    package_ndc: ["0573-0165-40"],
    product_ndc: ["0573-0165"],
  },
  purpose: ["Pain reliever/fever reducer"],
  warnings: ["Stomach bleeding warning applies to this product."],
  dosage_and_administration: ["Do not take more than directed."],
  active_ingredient: ["Ibuprofen 200 mg"],
};

describe("openFDA drug label helpers", () => {
  it("builds ids", () => {
    expect(labelSubjectId("31c6ac1a-2f97-47b0-8f6b-0c6dd705b5fe")).toBe("openfda.drug_label:31c6ac1a-2f97-47b0-8f6b-0c6dd705b5fe");
    expect(parseLabelSubjectId("openfda.drug_label:31c6ac1a-2f97-47b0-8f6b-0c6dd705b5fe")).toBe("31c6ac1a-2f97-47b0-8f6b-0c6dd705b5fe");
    expect(quoteSearchValue('a "quoted" value')).toBe('"a \\"quoted\\" value"');
  });

  it("maps records to subjects", () => {
    const subject = subjectFromRecord(config, label, "2026-05-29T16:00:00Z");
    expect(subject.id).toBe("openfda.drug_label:31c6ac1a-2f97-47b0-8f6b-0c6dd705b5fe");
    expect(subject.kind).toBe("openfda.drug_label");
    expect(subject.title).toBe("ADVIL (IBUPROFEN) label");
    expect(subject.status).toBe("done");
    expect(subject.native_status).toBe("otc");
    expect(subject.assignee).toBe("Haleon US Holdings LLC");
    expect(subject.priority).toBe(2);
    expect(subject.custom?.brand_names).toEqual(["ADVIL"]);
  });

  it("extracts drug label fields", () => {
    expect(labelIdFromRecord(label)).toBe("31c6ac1a-2f97-47b0-8f6b-0c6dd705b5fe");
    expect(drugNamesFromLabel(label)).toEqual(["ADVIL", "IBUPROFEN", "Ibuprofen 200 mg"]);
    expect(manufacturersFromLabel(label)).toEqual(["Haleon US Holdings LLC"]);
    expect(nativeStatus(label)).toBe("otc");
    expect(statusFromRecord(label)).toBe("done");
    expect(priorityFromRecord({ ...label, do_not_use: ["Do not use if allergic."] })).toBe(1);
  });

  it("labels and filters records", () => {
    expect(labelsFromRecord(config, label)).toEqual([
      "openfda",
      "drug-label",
      "otc",
      "search:openfda.brand_name:Advil",
      "effective_year:2025",
      "product_type:HUMAN OTC DRUG",
      "route:ORAL",
      "drug:ADVIL",
      "drug:IBUPROFEN",
      "drug:Ibuprofen 200 mg",
      "manufacturer:Haleon US Holdings LLC",
    ]);
    expect(matchesConfiguredFilters({ ...config, localDrug: "ibuprofen", localManufacturer: "haleon" }, label)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, localDrug: "acetaminophen" }, label)).toBe(false);
    expect(matchesConfiguredFilters({ ...config, localQuery: "fever reducer" }, label)).toBe(true);
    expect(matchesFilters(config, label, { labels_all: ["openfda", "drug-label", "otc"] })).toBe(true);
  });

  it("normalizes openFDA dates", () => {
    expect(parseOpenFdaDate("20250101")).toBe("2025-01-01T00:00:00.000Z");
    expect(parseOpenFdaDate(undefined)).toBeUndefined();
  });
});
