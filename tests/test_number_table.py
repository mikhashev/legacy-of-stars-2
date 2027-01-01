"""The table of Python's numbers the TypeScript core is held to is what Python says."""
import json
import unittest

from scripts import number_table


class NumberTableTest(unittest.TestCase):
    def test_the_table_is_what_python_writes(self):
        self.assertEqual(number_table.OUT.read_text(encoding="utf-8"), number_table.written(), "run scripts/number_table.py")
        self.assertEqual(json.loads(number_table.written()), number_table.table())


if __name__ == "__main__":
    unittest.main()
