/** @odoo-module **/

import { registry } from "@web/core/registry";
import { textField } from "@web/views/fields/text/text_field";

/**
 * Odoo 20 no longer renders fields of unknown types: show vectors (read as
 * their text representation) with the standard text field.
 */
registry.category("fields").add("pgvector", {
  ...textField,
  supportedTypes: ["pgvector"],
});
