import { getCrDetailForSystem } from "../db/crRepository.js";
import { getIssueDetail } from "../db/issueRepository.js";
import type { CrDetail, IssueDetail } from "../../shared/types.js";
import { getAppSetting, renderNamingPattern } from "../utils/namingPattern.js";
import { withDocumentTemplate } from "./docxVersionService.js";
import {
  formatDateDmy, participantNames, readTimelineDate, readZipEntries, replaceAllTextAcrossRuns,
  sanitizeFilename, stripHighlight, writeZipEntries, type CrTransportDocument
} from "./crTransportTemplateService.js";

const PREPARED_BOXES = 3;
const APPROVED_BOXES = 4;

export async function buildUatDocument(issueId: number): Promise<CrTransportDocument> {
  const detail = await getIssueDetail(issueId);
  if (!detail.issue) throw new Error("Issue not found.");

  const primaryCr = primaryCrLink(detail);
  const crDetail = primaryCr?.trkorr
    ? await getCrDetailForSystem(primaryCr.trkorr, primaryCr.sap_system_code || "DEV")
    : null;
  const pattern = await getAppSetting("filename_pattern_uat", "UAT {ISSUE_KEY}.docx");

  return withDocumentTemplate("uat", issueId, async (content) => {
    const values = buildUatValues(detail, crDetail);
    const name = renderNamingPattern(pattern, {
      ISSUE_KEY: detail.issue!.issue_key || String(issueId),
      CR_SAP: primaryCr?.trkorr || "",
      GLPI_NO: values["[GLPI No]"],
      PROJECT_NAME: detail.issue!.project_name || "",
      REQUESTER: participantNames(detail, "requester", "nickname"),
      ABAPER: participantNames(detail, "abaper", "nickname"),
      DATE: new Date().toISOString().split("T")[0],
      ENV: primaryCr?.sap_system_code || "DEV"
    });
    return {
      filename: sanitizeFilename(name.toLowerCase().endsWith(".docx") ? name : `${name}.docx`),
      buffer: renderUatDocument(content, values)
    };
  });
}

/** Signatures, sign-off dates and test results stay blank: they are filled in during the test. */
export function buildUatValues(detail: IssueDetail, crDetail: CrDetail | null): Record<string, string> {
  const issue = detail.issue!;
  const primaryCr = primaryCrLink(detail);
  const modules = issue.modules || [];
  const functionalCodes = modules.map((module) => module.code).filter((code) => code !== "ABAP");
  const evaluatorTeam = `SAP ${functionalCodes.join(" / ") || "ABAP"}`;

  const abapers = names(detail, ["abaper"]);
  const evaluators = without(names(detail, ["dev_evaluator", "qa_evaluator"]), abapers);
  const prepared = [
    ...abapers.map((name) => ({ name, team: "SAP ABAP" })),
    ...evaluators.map((name) => ({ name, team: evaluatorTeam }))
  ].slice(0, PREPARED_BOXES);
  // The IT people who prepared the change must not be offered as its approvers.
  const approved = without(names(detail, ["requester", "dev_tester", "qa_tester"]), [...abapers, ...evaluators]);

  const values: Record<string, string> = {
    "[ISSUE_NAME]": issue.issue_name || "",
    "[ISSUE_KEY]": issue.issue_key || "",
    "[CR SAP]": primaryCr?.trkorr || "",
    "[CR SAP Description]": crDetail?.request?.description || primaryCr?.cr_description_snapshot || "",
    "[GLPI No]": String((detail.glpi.find((ticket) => ticket.is_primary) || detail.glpi[0])?.ticket_number || ""),
    "[Module Name]": modules.map((module) => module.name).join(" / "),
    "[Module Code]": modules.map((module) => module.code).join(" / ") || issue.counter_module_code || "ABAP",
    "[Transaction Code]": transactionCodes(crDetail).join(", "),
    "[QA Tested Date (DD.MM.YYYY)]": formatDateDmy(readTimelineDate(detail.qaTimeline, "qa_tested_date"))
  };
  for (let box = 1; box <= PREPARED_BOXES; box += 1) {
    values[`[Prepared By ${box}]`] = prepared[box - 1]?.name || "";
    values[`[Prepared Team ${box}]`] = prepared[box - 1]?.team || "";
  }
  for (let box = 1; box <= APPROVED_BOXES; box += 1) values[`[Approved By ${box}]`] = approved[box - 1] || "";
  return values;
}

export function renderUatDocument(template: Buffer, values: Record<string, string>): Buffer {
  const entries = readZipEntries(template);
  const documentEntry = entries.find((entry) => entry.name === "word/document.xml");
  if (!documentEntry) throw new Error("UAT template is missing word/document.xml.");
  let xml = documentEntry.data.toString("utf8");
  for (const [placeholder, value] of Object.entries(values)) xml = replaceAllTextAcrossRuns(xml, placeholder, value);
  documentEntry.data = Buffer.from(stripHighlight(xml), "utf8");
  return writeZipEntries(entries);
}

function primaryCrLink(detail: IssueDetail) {
  return detail.crLinks.find((link) => link.is_primary) || detail.crLinks[0];
}

function names(detail: IssueDetail, roles: string[]) {
  const all = roles.flatMap((role) => participantNames(detail, role, "full").split("; ")).filter(Boolean);
  return without(all, []);
}

/** Unique names in order, leaving out everyone in `excluded` (case-insensitive). */
function without(people: string[], excluded: string[]) {
  const seen = new Set(excluded.map((name) => name.toLowerCase()));
  return people.filter((name) => {
    const key = name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function transactionCodes(crDetail: CrDetail | null) {
  const codes = (crDetail?.objects || [])
    .filter((object) => object.object_type === "TRAN")
    .map((object) => (object.object_name || "").trim())
    .filter(Boolean);
  return [...new Set(codes)];
}
