import { EXCLUSION_FIELDS, normalizeExclusions } from "../../../../services/feed-exclusions";
import { i18n } from "../../../../services/localization";
import type { FeedExclusion } from "../../../../models/feed";

const fieldLabels = {
  title: ["exclusionTitle", "Título"],
  description: ["exclusionBody", "Cuerpo"],
  url: ["exclusionUrl", "URL"],
  categories: ["categories", "Categorías"]
};

function addExclusionRow(rule: FeedExclusion = { type: "text", value: "", fields: ["title"] }) {
  const row = document.createElement("tr");
  const type = document.createElement("select");
  type.setAttribute("aria-label", i18n("exclusionType", "Tipo"));
  for (const [value, label] of [["text", i18n("exclusionText", "Texto")], ["regex", "Regex"]]) {
    type.add(new Option(label, value));
  }
  type.value = rule.type;
  const value = document.createElement("input");
  value.value = rule.value;
  value.setAttribute("aria-label", i18n("exclusionValue", "Texto o expresión"));
  const fields = document.createElement("details");
  const summary = document.createElement("summary");
  const updateSummary = () => {
    summary.textContent = [...fields.querySelectorAll<HTMLInputElement>("input:checked")].map((input) => input.dataset.label).join(", ")
      || i18n("exclusionFields", "Buscar en");
  };
  fields.append(summary);
  for (const field of EXCLUSION_FIELDS) {
    const [key, fallback] = fieldLabels[field];
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = field;
    checkbox.checked = rule.fields.includes(field);
    checkbox.dataset.label = i18n(key, fallback);
    checkbox.onchange = updateSummary;
    label.append(checkbox, document.createTextNode(checkbox.dataset.label));
    fields.append(label);
  }
  updateSummary();
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = i18n("delete", "Borrar");
  remove.onclick = () => row.remove();
  for (const control of [type, value, fields, remove]) {
    const cell = document.createElement("td");
    cell.append(control);
    row.append(cell);
  }
  document.getElementById("exclusion-rows").append(row);
  return value;
}

export function setExclusionRows(rules: unknown) {
  document.getElementById("exclusion-rows").replaceChildren();
  for (const rule of normalizeExclusions(rules)) addExclusionRow(rule);
}

export function readExclusionRows(): FeedExclusion[] {
  return [...document.querySelectorAll<HTMLTableRowElement>("#exclusion-rows tr")].map((row) => {
    const type = row.querySelector("select");
    return {
      type: type.value as FeedExclusion["type"],
      value: row.querySelector("input").value.trim(),
      fields: [...row.querySelectorAll<HTMLInputElement>("input[type='checkbox']:checked")].map((option) => option.value as FeedExclusion["fields"][number])
    };
  });
}

export function validateExclusions(rules: FeedExclusion[]) {
  for (const rule of rules) {
    if (!rule.value || !rule.fields.length) throw new Error(i18n("exclusionRequired", "Cada regla necesita un texto y al menos un campo."));
    if (rule.type === "regex") {
      try { new RegExp(rule.value, "i"); } catch {
        throw new Error(i18n("invalidExclusionRegex", "Una expresión regular no es válida."));
      }
    }
  }
}

document.getElementById("add-exclusion").onclick = () => addExclusionRow().focus();
