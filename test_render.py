import unittest
from fractions import Fraction
from render import exact_rate, frame_count
class Timing(unittest.TestCase):
    def test_ntsc(self):
        self.assertEqual(exact_rate(23.976), Fraction(24000,1001))
        self.assertEqual(exact_rate(29.97), Fraction(30000,1001))
        self.assertEqual(exact_rate(59.94), Fraction(60000,1001))
    def test_intervals(self):
        self.assertEqual(frame_count(0,1.001,29.97),30)
        self.assertEqual(frame_count('0.1','0.2',60),6)
        self.assertEqual(frame_count('0.1','0.11',60),1)
        self.assertEqual(frame_count(0,100.1,59.94),6000)
    def test_bad_rate(self):
        with self.assertRaises(ValueError):exact_rate(0)
if __name__=='__main__':unittest.main()
