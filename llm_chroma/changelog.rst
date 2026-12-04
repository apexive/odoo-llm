20.0.1.0.0 (2026-12-04)
~~~~~~~~~~~~~~~~~~~~~~~

* [MIG] Ported to Odoo 20.0 from 18.0.1.0.0
* [FIX] Chunk vector search returned no results: the Odoo domain was passed
  as Chroma "where" filter (only metadata dicts are converted now)
