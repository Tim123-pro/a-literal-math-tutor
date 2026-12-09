# Copyright 2026 Google LLC
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#    http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.
# ==============================================================================

"""Numerical implementation of euclidean geometry."""

import math

import numpy as np

ATOM = 1e-12
NumPoint = np.ndarray


# Points are numpy arrays of length 2. The functions below use plain arithmetic on the two coordinates instead of
# numpy.linalg (norm, det, solve), which is several times slower on such small inputs, above all in WebAssembly.
def distance(a: NumPoint, b: NumPoint) -> float:
  return math.hypot(float(a[0]) - float(b[0]), float(a[1]) - float(b[1]))


def normalize(v: NumPoint) -> NumPoint:
  return v / math.hypot(float(v[0]), float(v[1]))


def perp_rot(v: NumPoint) -> NumPoint:
  [x, y] = v
  return np.array([y, -x])


def direction(v: NumPoint) -> float:
  return math.atan2(float(v[1]), float(v[0])) / math.pi


def midpoint(a: NumPoint, b: NumPoint) -> NumPoint:
  return (a + b) / 2


def orientation(a: NumPoint, b: NumPoint, c: NumPoint) -> int:
  ax, ay = float(a[0]), float(a[1])
  det = (float(b[0]) - ax) * (float(c[1]) - ay) - (float(b[1]) - ay) * (float(c[0]) - ax)
  if det > ATOM:
    return 1
  elif det < -ATOM:
    return -1
  else:
    return 0


def collinear(a: NumPoint, b: NumPoint, c: NumPoint) -> bool:
  return orientation(a, b, c) == 0


class NumLine:
  """A point x is in the line if x*n = c where n is a vector of unit length."""

  def __init__(self, n: NumPoint, c: float):
    assert abs(math.hypot(float(n[0]), float(n[1])) - 1) <= 1e-8, n
    self.n: NumPoint = n
    self.c: float = c

  @classmethod
  def through1(cls, n: NumPoint, a: NumPoint) -> "NumLine":
    """A line passing through `a` with a normal vector `n`."""
    return cls(n, float(a[0]) * float(n[0]) + float(a[1]) * float(n[1]))

  @classmethod
  def through(cls, a: NumPoint, b: NumPoint) -> "NumLine":
    return cls.through1(perp_rot(normalize(b - a)), a)

  def direction(self) -> float:
    return (direction(self.n) + 0.5) % 1

  def distance(self, a: NumPoint) -> float:
    return abs(self.c - (float(a[0]) * float(self.n[0]) + float(a[1]) * float(self.n[1])))

  def position(self, a: NumPoint) -> float:
    """Position of a on the line as a single number."""
    return -(float(self.n[1]) * float(a[0]) - float(self.n[0]) * float(a[1]))


def intersect_ll(line1: NumLine, line2: NumLine):
  a11, a12, a21, a22 = float(line1.n[0]), float(line1.n[1]), float(line2.n[0]), float(line2.n[1])
  det = a11 * a22 - a12 * a21
  if abs(det) < ATOM:
    return None
  return np.array(((line1.c * a22 - a12 * line2.c) / det, (a11 * line2.c - line1.c * a21) / det))


def perp_bisector(a: NumPoint, b: NumPoint) -> NumLine:
  return NumLine.through1(normalize(b - a), midpoint(a, b))


class NumCircle:
  """A point x is on a circle if its distance from center = r."""

  def __init__(self, center: NumPoint, r: float):
    self.center: NumPoint = center
    self.r: float = r

  @classmethod
  def through1(cls, center: NumPoint, a: NumPoint) -> "NumCircle":
    r = distance(a, center)
    return NumCircle(center, r)

  @classmethod
  def through(cls, a: NumPoint, b: NumPoint, c: NumPoint) -> "NumCircle":
    center = intersect_ll(
        perp_bisector(a, b),
        perp_bisector(a, c),
    )
    return NumCircle.through1(center, a)

  def distance(self, a: NumPoint) -> float:
    return abs(distance(self.center, a) - self.r)
