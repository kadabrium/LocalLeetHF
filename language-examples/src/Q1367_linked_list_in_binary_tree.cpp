#include <cstddef>
#include <LLHFCpp/ListNode.h>
#include <LLHFCpp/TreeNode.h>

class Solution1367 {

public:
    bool isSubPath(ListNode* head, TreeNode* root) {
        if (root == NULL) return false;
        if (head->val == root->val && traverse(root, head)) return true;

        return isSubPath(head , root->left) || isSubPath(head, root->right);
    }

private:
    bool traverse(TreeNode* root , ListNode* head) {
      if (head == nullptr) return true;
      if (root) {
          if (head->val == root->val) {
              return (traverse(root->left , head->next) || traverse(root->right , head->next));
          }
      }
      return false;
    }
};
