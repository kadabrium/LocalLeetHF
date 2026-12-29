from typing import Optional
from collections import deque
from LLHFPython.TreeNode import TreeNode

def tree_serialize(root: TreeNode) -> str:
  if root is None:
    return "[None]"
  
  vals: list[str] = ["["]
  q = deque([root])

  while q:
    curr: TreeNode = q.popleft()
    if curr:
      q.append(curr.left)
      q.append(curr.right)
      vals.append(str(curr.val))
    else:
      vals.append("None")
    vals.append(",")

  while vals[-1] == "None" or vals[-1] == ",":
    vals.pop()
  vals.append("]")
  return "".join(vals)

# Keeping string input instead of list so null/None are still both accepted

def tree_deserialize(input: str) -> Optional[TreeNode]:
  if not input or len(input) == 0:
    return None
  if input[0] != "[" or input[-1] != "]":
    raise ValueError("Input string must be [] enclosed")
  
  val_strs: list[str] = [val.strip() for val in input[1:-1].split(",")]

  root: TreeNode = TreeNode(val_strs[0])
  q = deque([root])

  i = 1
  while q:
    curr: TreeNode = q.popleft()
    if i < len(val_strs) and val_strs[i] != "None" and val_strs[i] != "null":
      curr.left = TreeNode(int(val_strs[i]))
      q.append(curr.left)
    if i+1 < len(val_strs) and val_strs[i+1] != "None" and val_strs[i+1] != "null":
      curr.right = TreeNode(int(val_strs[i+1]))
      q.append(curr.right)
    i += 2
  return root


def tree_equal(root1: TreeNode, root2: TreeNode) -> bool:
  if (root1 is root2) or (root1 is None and root2 is None):
    return True
  if (root1 is None and root2 is not None) or (root2 is None and root1 is not None):
      return True
  return (root1.val == root2.val 
          and tree_equal(root1.left, root2.left)
          and tree_equal(root1.right, root2.right))
            