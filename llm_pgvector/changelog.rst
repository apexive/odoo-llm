20.0.1.0.0 (2026-12-03)
~~~~~~~~~~~~~~~~~~~~~~~

* [MIG] Ported to Odoo 20.0 from 18.0.1.0.0
* [MIG] ``PgVector`` field rewritten for the Odoo 20 field API (``_column_type``,
  explicit cache / record / read conversions)
* [FIX] Vectors are displayed in the web client again (``pgvector`` field widget)
* [MIG] ``ir.access`` security, ``models.Constraint``, search ``<group>``

