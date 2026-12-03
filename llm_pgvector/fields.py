import logging

import numpy as np
from pgvector import Vector
from pgvector.psycopg2 import register_vector

from odoo import fields
from odoo.tools.misc import SENTINEL, Sentinel

_logger = logging.getLogger(__name__)


class PgVector(fields.Field):
    """PgVector field for Odoo, using pgvector extension for PostgreSQL.

    This field stores vector embeddings in PostgreSQL using the pgvector extension.

    The cache holds the database (text) representation, which can be compared
    safely; records expose a numpy array and ``read()`` the text representation.

    :param int dimension: Optional dimension of the vector. If provided, the column
                          will be created with the specified dimension constraint.
    """

    type = "pgvector"
    _column_type = ("vector", "vector")

    dimension: int | None = None  # Vector dimensions

    def __init__(
        self, string: str | Sentinel = SENTINEL, dimension: int | None = None, **kwargs
    ):
        super().__init__(string=string, dimension=dimension, **kwargs)

    @property
    def column_type(self):
        """Column type, with the dimension constraint when one is set."""
        dim_spec = f"({self.dimension})" if self.dimension else ""
        return ("vector", f"vector{dim_spec}")

    def _to_vector_text(self, value):
        """Convert a list, numpy array or text value to pgvector's text format."""
        if value is None or value is False:
            return None
        try:
            if isinstance(value, str):
                vector = Vector.from_text(value)
            elif isinstance(value, Vector):
                vector = value
            else:
                vector = Vector(value)
            if self.dimension and len(vector.to_numpy()) != self.dimension:
                raise ValueError(f"expected {self.dimension} dimensions")
            return vector.to_text()
        except (ValueError, TypeError) as e:
            _logger.warning("Error converting vector: %s. Returning NULL.", e)
            return None

    def convert_to_column(self, value, record, values=None, validate=True):
        """Convert Python value to database format using pgvector.Vector."""
        return self._to_vector_text(value)

    def convert_to_cache(self, value, record, validate=True):
        """Convert a value (written or read from the database) to cache format."""
        return self._to_vector_text(value)

    def convert_to_record(self, value, record):
        """Expose the vector as a numpy array.

        Values read from the database reach the cache unconverted: text, or a
        pgvector object once ``register_vector()`` was called on the connection.
        """
        text = self._to_vector_text(value)
        return False if text is None else Vector.from_text(text).to_numpy()

    def convert_to_write(self, value, record):
        return self._to_vector_text(value) or False

    def convert_to_read(self, value, record, use_display_name=True):
        """``read()`` results must be JSON serializable."""
        return self._to_vector_text(value) or False
