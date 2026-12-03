20.0.1.0.0 (2026-12-03)
~~~~~~~~~~~~~~~~~~~~~~~

* [MIG] Ported to Odoo 20.0 from 18.0.2.0.0
* [MIG] Generation ``message_create`` events use ``_llm_stream_event()`` (attachments
  included in the store payload)
* [MIG] Media generation form, message and composer patches adapted to Owl 3 and
  Material Symbols icons; attachments uploaded through ``ir.attachment.raw``
* [FIX] Providers without I/O schema support no longer fail when a generation model
  is created
* [MIG] Removed obsolete 16.0 migration scripts
