const metadataTags = new Set(["VERSION", "FIRSTUSER", "FIRSTDATE", "FIRSTTIME", "LASTUSER", "LASTDATE", "LASTTIME", "CREATED", "CHANGED", "AUTHOR", "TIMESTAMP", "ID", "IDREF"]);

const propertyLabels = { CAPTION: "Description", T_CAPTION: "Translated description", NEXTPAGE: "Next page", PAGEORTN: "Page orientation", PAGEFORMAT: "Page format", STDSTYLE: "Default style", WTYPE: "Window type", SECTTYPE: "Section type", OUTATTR: "Output Options", COND: "Conditions", TYPENAME: "Reference type", TYPING: "Typing", IOTYPE: "Parameter direction", U_LEFT: "Left position unit", U_TOP: "Top position unit", U_WIDTH: "Width unit", TEXT_AREA: "Text area", STYLE_NAME: "Style", FHEIGHT: "Height", FWIDTH: "Width" };
const objectTypes = { PAGE: "Page", WINDOW: "Window", TEXT: "Text", CODE: "Program Lines", COMMAND: "Command", GRAPHIC: "Graphic", ADDRESS: "Address", FOLDER: "Folder", LOOP: "Loop", ALTERNATIVE: "Alternative", TEMPLATE: "Template", TABLE: "Table", EVENT: "Event" };
const sectionTypes = { S: "Template", C: "Table", R: "Table Line", E: "Table Column" };
const interfaceTypes = { I: "Import", E: "Export", T: "Tables", X: "Exceptions", C: "Changing" };
const globalTypes = { GDATA: "Global Data", GTYPES: "Types", TYPES: "Types", REFFIELDS: "Currency/Quantity Fields", INIT: "Initialization", INITIALIZATION: "Initialization", ROUTINES: "Form Routines", FORMROUTINES: "Form Routines", FORMS: "Form Routines" };

function tag(node) { return Object.keys(node || {}).find(key => key !== ":@" && key !== "#text"); }
function children(node) { return node?.[tag(node)] || []; }
function child(node, name) { return children(node).find(item => tag(item) === name); }
function scalar(node) {
  for (const item of children(node)) {
    if (item["#text"] !== undefined) return String(item["#text"]);
    if (tag(item)) { const value = scalar(item); if (value !== "") return value; }
  }
  return "";
}
function field(node, name) { return scalar(child(node, name)); }
function label(name) { return propertyLabels[name] || name; }
function join(parent, name) { return parent ? `${parent} / ${name}` : name; }

// SAP XML represents the Form Builder nodes through PAGETREE, OBJ and SUCC.
// These serialization containers are traversal links; only named repository nodes form the displayed hierarchy.
function firstNodes(container) {
  if (!container) return [];
  if (tag(container) === "NODE") return [container];
  return children(container).flatMap(item => tag(item) ? firstNodes(item) : []);
}

export function smartFormBuilderProperties(root) {
  const variants = children(child(root, "VARHEADER")).filter(item => tag(item) && child(item, "PAGETREE"));
  if (!variants.length) return null;
  const properties = new Map();
  const siblingCounts = new Map();
  const siblingPositions = new Map();

  function put(section, key, display, value, meta = {}) {
    properties.set(`${section}\0${key}`, { section, property: display, value: String(value ?? ""), ...meta });
  }

  function flatten(nodes, section, keys = [], names = [], meta = {}) {
    const counts = new Map();
    for (const node of nodes) {
      const type = tag(node);
      if (!type || metadataTags.has(type) || ["NODE", "SUCC", "PAGETREE", "PROC_CTRL"].includes(type)) continue;
      const itemName = type === "item" ? field(node, "NAME") || field(node, "FIELDNAME") || field(node, "KEY") : "";
      const identity = itemName || type;
      const occurrence = (counts.get(identity) || 0) + 1;
      counts.set(identity, occurrence);
      const suffix = occurrence > 1 ? ` [${occurrence}]` : "";
      const key = `${type}${itemName ? `:${itemName}` : ""}${suffix}`;
      const name = `${itemName || label(type)}${suffix}`;
      const nextKeys = [...keys, key], nextNames = [...names, name];
      const attributes = node[":@"] || {};
      for (const [attribute, value] of Object.entries(attributes)) {
        if (/^@_(?:id|idref|xmlns|timestamp)$/i.test(attribute)) continue;
        put(section, [...nextKeys, attribute].join("/"), [...nextNames, attribute.replace(/^@_/, "")].join(" / "), value, meta);
      }
      const content = children(node);
      const value = content.filter(item => item["#text"] !== undefined).map(item => item["#text"]).join("");
      if (value !== "" || !content.some(item => tag(item))) put(section, nextKeys.join("/"), nextNames.join(" / "), value, meta);
      flatten(content, section, nextKeys, nextNames, meta);
    }
  }

  const header = child(root, "HEADER");
  flatten(children(header), "Global Settings / Form Attributes", ["HEADER"], []);
  for (const element of children(child(root, "INTERFACE"))) {
    if (!tag(element)) continue;
    const direction = interfaceTypes[field(element, "IOTYPE")] || "Parameters";
    const name = field(element, "NAME");
    const section = `Global Settings / Form Interface / ${direction}${name ? ` / ${name}` : ""}`;
    flatten(children(element), section, ["INTERFACE"], []);
  }
  for (const element of children(root)) {
    const type = tag(element);
    if (!type || ["HEADER", "INTERFACE", "VARHEADER"].includes(type)) continue;
    const section = `Global Settings / Global Definitions / ${globalTypes[type] || type}`;
    flatten(children(element), section, [type], []);
  }

  function visit(node, parent) {
    const nodeCode = field(node, "NODETYPE");
    const object = child(node, "OBJ");
    const payload = children(object).filter(item => tag(item));
    const definition = payload[0];
    const descendants = [...firstNodes(object), ...firstNodes(child(node, "SUCC"))];
    if (!definition && ["RP", "RC"].includes(nodeCode)) {
      for (const next of descendants) visit(next, parent);
      return;
    }

    const type = tag(definition) || nodeCode || "Node";
    const displayType = type === "SECTION" ? sectionTypes[field(definition, "SECTTYPE")] || "Section" : objectTypes[type] || type;
    const technicalName = field(definition, "NAME") || field(node, "NAME");
    const caption = field(definition, "CAPTION");
    const position = (siblingPositions.get(parent) || 0) + 1;
    siblingPositions.set(parent, position);
    const name = technicalName || `${displayType} ${position}`;
    const siblingKey = `${parent}\0${name}`;
    const count = (siblingCounts.get(siblingKey) || 0) + 1;
    siblingCounts.set(siblingKey, count);
    const section = join(parent, `${name}${count > 1 ? ` [${count}]` : ""}`);
    const meta = { nodeType: displayType, nodeCaption: caption || undefined };
    put(section, "NODETYPE", "Node type", displayType, meta);
    put(section, "POSITION", "Position", position, meta);
    for (const item of payload) flatten(children(item), section, [tag(item)], [], meta);
    flatten(children(node).filter(item => !["NODETYPE", "OBJ", "SUCC"].includes(tag(item))), section, ["NODE"], [], meta);
    for (const next of descendants) visit(next, section);
  }

  variants.forEach((variant, index) => {
    const variantName = variants.length > 1 ? field(variant, "NAME") || `Variant ${index + 1}` : "";
    const attributes = variantName ? `Global Settings / Form Attributes / ${variantName}` : "Global Settings / Form Attributes";
    flatten(children(variant), attributes, ["VARHEADER"], []);
    const parent = variantName ? `Pages and Windows / ${variantName}` : "Pages and Windows";
    for (const node of firstNodes(child(variant, "PAGETREE"))) visit(node, parent);
  });
  return properties;
}
