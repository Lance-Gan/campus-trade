"""Executable examples for the v1 score, after evidence selection and adjudication."""
from decimal import Decimal, ROUND_HALF_UP
from fractions import Fraction
import unittest

WEIGHTS = {"seller": {"fulfillment": 40, "accuracy": 35, "meetup": 25},
           "buyer": {"fulfillment": 60, "meetup": 40}}


def score(role, trade_count, partners, observations):
    if trade_count < 5 or partners < 3:
        return None
    total = Fraction()
    denominator = 0
    for dimension, weight in WEIGHTS[role].items():
        successes, count = observations.get(dimension, (0, 0))
        if not 0 <= successes <= count <= trade_count:
            raise ValueError("Invalid dimension evidence")
        if count:
            total += weight * Fraction(successes + 2, count + 4)
            denominator += weight
    if not denominator:
        return None
    value = 100 * total / denominator
    return int((Decimal(value.numerator) / Decimal(value.denominator)).quantize(
        Decimal("1"), rounding=ROUND_HALF_UP))


class TrustExamples(unittest.TestCase):
    def test_cold_start(self):
        self.assertIsNone(score("seller", 0, 0, {}))
        self.assertIsNone(score("buyer", 5, 2, {"fulfillment": (5, 5)}))

    def test_missing_coverage_and_sample_strength(self):
        self.assertEqual(score("seller", 5, 5, {"fulfillment": (5, 5)}), 78)
        self.assertEqual(score("seller", 20, 10, {"fulfillment": (20, 20)}), 92)
        self.assertIsNone(score("buyer", 5, 5, {}))

    def test_role_and_correction(self):
        observed = {"fulfillment": (5, 5), "accuracy": (4, 5)}
        self.assertEqual(score("seller", 5, 5, observed), 73)
        self.assertEqual(score("buyer", 5, 5, observed), 78)
        self.assertEqual(score("seller", 5, 5, {**observed, "accuracy": (4, 4)}), 76)

    def test_bounds(self):
        for role in WEIGHTS:
            for count in range(5, 51):
                for successes in range(count + 1):
                    self.assertIn(score(role, count, 5, {"fulfillment": (successes, count)}),
                                  range(101))


if __name__ == "__main__":
    unittest.main()
