import unittest
from _python_setup import normalize_src_path
from LLHFPython.TreeNode import TreeNode
from LLHFPython.TreeUtils import *
Solution0543 = normalize_src_path("Q0543_diameter_of_binary_tree.py", "Solution0543")

class TestSolution0543(unittest.TestCase):
  def setUp(self):
    self.solution = Solution0543()

  def test_case0(self):
    root = tree_deserialize("[1,2,3,4,5,6,7]")
    output = self.solution.diameterOfBinaryTree(root)
    target = 4
    self.assertEqual(output, target)

  def test_case1(self):
    root = tree_deserialize("[4,-7,-3,null,null,-9,-3,9,-7,-4,null,6,null,-6,-6,null,null,0,6,5,null,9,null,null,-1,-4,null,null,null,-2]")
    output = self.solution.diameterOfBinaryTree(root)
    target = 8
    self.assertEqual(output, target)

  def test_case2(self):
    root = tree_deserialize("[1,2,3,4,5]")
    output = self.solution.diameterOfBinaryTree(root)
    target = 3
    self.assertEqual(output, target)

  def test_case3(self):
    root = tree_deserialize("[1,null,2,null,3,null,4,null,5]")
    output = self.solution.diameterOfBinaryTree(root)
    target = 4
    self.assertEqual(output, target)

  def test_case4(self):
    root = tree_deserialize("[3,1,4,null,2]")
    output = self.solution.diameterOfBinaryTree(root)
    target = 3
    self.assertEqual(output, target)

  def test_case5(self):
    root = tree_deserialize("[1,2,3]")
    output = self.solution.diameterOfBinaryTree(root)
    target = 2
    self.assertEqual(output, target)

  def test_case6(self):
    root = tree_deserialize("[1,2,3,4,null,null,5]")
    output = self.solution.diameterOfBinaryTree(root)
    target = 4
    self.assertEqual(output, target)

  def test_case7(self):
    root = tree_deserialize("[1,2,null,4,5]")
    output = self.solution.diameterOfBinaryTree(root)
    target = 2
    self.assertEqual(output, target)

if __name__ == "__main__":
  unittest.main()