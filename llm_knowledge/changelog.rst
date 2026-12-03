20.0.1.0.0 (2026-12-03)
~~~~~~~~~~~~~~~~~~~~~~~

* [MIG] Ported to Odoo 20.0 from 18.0.1.1.0
* [MIG] ``ir.attachment.datas`` was removed: resources read and write ``raw``;
  text attachments are decoded explicitly
* [MIG] Vector search: ``_search_embedding`` no longer writes ``env.context``
  (read-only); ``search()`` takes ``domain``
* [MIG] ``ir.access`` security, ``models.Constraint``, kanban card menu,
  search ``<group>`` without attributes, Material Symbols icons
* [FIX] The "embedding did not complete" notification showed a tuple
