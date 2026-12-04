20.0.1.0.0 (2026-12-03)
~~~~~~~~~~~~~~~~~~~~~~~

* [MIG] Ported to Odoo 20.0 from 18.0.1.0.0
* [MIG] Security converted to ``ir.access``; views use Material Symbols icons and
  Bootstrap 5 classes; search ``<group>`` without attributes
* [MIG] Job monitoring sends the output message with ``_llm_stream_event()`` and
  starts a new transaction on each poll (``invalidate_recordset``)
* [FIX] "Retry Failed Jobs", queue position and "view jobs" actions referenced
  invalid fields, values or view types
* [FIX] Success rate was displayed multiplied by 100
* [FIX] Jobs waiting in the provider's queue are no longer sent to the provider again,
  and jobs completed by the provider itself no longer log an error

18.0.1.0.0 (2025-10-23)
~~~~~~~~~~~~~~~~~~~~~~~

* [MIGRATION] Migrated to Odoo 18.0
* [FIX] Removed deprecated numbercall field from cron jobs
* [IMP] Updated views (tree→list, attrs→direct attributes)

16.0.1.0.0 (2025-01-07)
~~~~~~~~~~~~~~~~~~~~~~~

* [INIT] Initial release of LLM Generate Job module (renamed from LLM Generation Job)
* [ADD] Generation job lifecycle management (Draft → Queued → Running → Completed/Failed/Cancelled)
* [ADD] Provider-specific queue management with concurrency control
* [ADD] Flexible generation options (direct vs queued)
* [ADD] Comprehensive job monitoring and statistics
* [ADD] Auto-retry mechanism for failed jobs
* [ADD] Performance metrics and queue health monitoring
* [ADD] Cron jobs for queue processing and status checking
* [ADD] Management views for jobs and queues
* [ADD] Provider integration interface with fallback to direct generation
* [ADD] PostgreSQL advisory locking integration
* [ADD] Security access rights for users and managers
* [FEAT] Backward compatibility with existing generation system
* [FEAT] Input/output message tracking with renamed fields (input_message_id, output_message_id)
* [FEAT] Real-time job status updates and progress monitoring
* [REFACTOR] Thread extension now only overrides generate_response() method instead of generate()
