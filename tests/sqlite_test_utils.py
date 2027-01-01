from contextlib import contextmanager
import tempfile
from pathlib import Path

from app import db


@contextmanager
def temporary_sqlite_db(filename):
    with tempfile.TemporaryDirectory() as tmpdir:
        path = str(Path(tmpdir) / filename)
        db.init(path, "play")
        con = db.connect(path)
        try:
            yield con, path, tmpdir
        finally:
            con.close()
