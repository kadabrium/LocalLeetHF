#include <string>
#include <string_view>
#include <deque>
#include <vector>
#include <charconv>
#include <system_error>
#include <unordered_set>
#include <initializer_list>
#include "TreeNode.h"

namespace {
inline static std::vector<std::string_view> splitInput(std::string_view input) {
  std::vector<std::string_view> vals;
  // trim outer [], then trim surrounding ws of each item
  if (input[0] != '[' || input[input.size() - 1] != ']') 
    throw std::invalid_argument("Input must be enclosed in []");
  
  size_t i = 1, j = 1;
  while (j < input.size() - 1) {
    if (input[j] == ',') {
      // trim ws
      size_t m = i, n = j - 1;
      while (m < n && std::isspace(input[m])) m++;
      while (n > m && std::isspace(input[n])) n--;
      vals.push_back(std::string_view(input.data() + m, 1 + n - m));
      i = j + 1;
    }
    j++;
  }
  // last item
  if (i < j) {
    size_t m = i, n = j-1;
    while (m < n && std::isspace(input[m])) m++;
    while (n > m && std::isspace(input[n])) n--;
    vals.push_back(std::string_view(input.data() + m, 1+n - m));
  }

  return vals;
}


inline static TreeNode* newNode(std::string_view valStr) {
  int num{};
  auto [end, error] = std::from_chars(valStr.data(), valStr.data()+valStr.size(), num);
  if (error != std::errc{} || end != valStr.data() + valStr.size())
    throw std::invalid_argument("Input contains invalid or out-of-range number");
  return new TreeNode(num);
}
inline static bool isNull(std::string_view valStr) {
  return valStr == "null" || valStr == "None";
}
}

inline static TreeNode* treeDeserialize(std::string input) {
  std::vector<std::string_view> valStrs = splitInput(input);
  if (valStrs.size() == 0 || isNull(valStrs[0])) return nullptr;

  std::deque<TreeNode*> q;
  auto* root = newNode(valStrs[0]);
  q.push_back(root);

  size_t i = 1;
  while (!q.empty()) {
    auto* curr = q.front(); q.pop_front();

    if (i < valStrs.size() && !isNull(valStrs[i])) {
      curr->left = newNode(valStrs[i]);
      q.push_back(curr->left);
    }
    if (i+1 < valStrs.size() && !isNull(valStrs[i+1])) {
      curr->right = newNode(valStrs[i+1]);
      q.push_back(curr->right);
    }
    i += 2;
  }

  return root;
}

inline static std::string treeSerialize(TreeNode* root) {
  if (root == nullptr) return "[null]";
  std::string res = "[";
  std::deque<TreeNode*> q;
  q.push_back(root);
  while(!q.empty()) {
    auto* curr = q.front(); q.pop_front();
    if (curr == nullptr) { 
      res += "null, "; 
    }
    else { 
      res += std::to_string(curr->val);
      res += ", ";
      q.push_back(curr->left); 
      q.push_back(curr->right);
    }
  }
  size_t j = res.size()-1;
  while (!std::isdigit(res[j])) j--;
  res.resize(j + 1);
  res.push_back(']');
  return res;

}

inline static bool treeEqual(TreeNode* root1, TreeNode* root2) {
  if (root1 == root2) return true;
  if ((root1 == nullptr && root2 != nullptr)
    || (root2 == nullptr && root1 != nullptr)) return false;

  return root1->val == root2->val && treeEqual(root1->left, root2->left) 
    && treeEqual(root1->right, root2->right);
}

// roots may share nodes (output aliasing inputs)
// so collect from all first, then delete each once
inline static void treeFreeAll(std::initializer_list<TreeNode*> roots) {
  std::unordered_set<TreeNode*> seen;
  std::vector<TreeNode*> stack(roots);
  while (!stack.empty()) {
    TreeNode* n = stack.back(); stack.pop_back();
    if (n == nullptr || !seen.insert(n).second) continue; 

    stack.push_back(n->left);
    stack.push_back(n->right);
  }
  for (TreeNode* n : seen) delete n;
}

template <typename... Roots>
inline static void treeFree(Roots*... roots) { treeFreeAll({roots...}); }