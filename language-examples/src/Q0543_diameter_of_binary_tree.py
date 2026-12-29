from typing import Optional

from LLHFPython.TreeNode import TreeNode

class Solution0543:
    def diameterOfBinaryTree(self, root: Optional[TreeNode]) -> int:
        diameter = [0]
        
        def traverse(node):
            if not node:
                return 0
            
            left = traverse(node.left)
            right = traverse(node.right)
            diameter[0] = max(diameter[0], left + right)
            
            return max(left, right) + 1
        
        traverse(root)
        return diameter[0]
