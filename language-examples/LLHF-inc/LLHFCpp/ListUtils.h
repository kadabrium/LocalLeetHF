#pragma once
#include <string>
#include <system_error>
#include <unordered_set>
#include <initializer_list>
#include "ListNode.h"

inline static ListNode* listDeserialize(const std::string& input) {
  if (input[0] != '[' || input[input.size() - 1] != ']') 
    throw std::invalid_argument("Input must be enclosed in []");
  ListNode* root = nullptr, *it = nullptr; 
  size_t i = 1, j = 1;
  while (j < input.size() - 1) {
    while (j < input.size() - 1 && input[j] != ',') j++;
    try {
      int nodeVal = stoi(input.substr(i, j-i));
      if (!root) { 
        it = new ListNode(nodeVal);
        root = it; 
      }
      else {
        it->next = new ListNode(nodeVal);
        it = it->next;
      }
    }
    catch (std::logic_error) {
      throw std::invalid_argument("Input contains invalid or out-of-range number");
    }
    i = j + 1;
    while (i < input.size() - 1 
      && (input[i] > '9' || input[i] < '0')
      && input[i] != '-') i++;
    j = i;
  }
  return root;
}

inline static std::string listSerialize(ListNode* root) {
  std::string vals = "[";
  if (!root) return vals;
  for (auto it = root; it != nullptr; it = it->next) {
    vals += std::to_string(it->val);
    if (it->next != nullptr) vals += ", ";
    else { vals += ']'; break; }
  }
  return vals;

}

inline static bool listEqual(ListNode* root1, ListNode* root2) {
  ListNode* i1 = root1, *i2 = root2;
  while (i1 != nullptr && i2 != nullptr) {
    if (i1 == i2) return true;
    if (i1->val == i2->val) {
      i1 = i1->next; i2 = i2->next;
    } 
    else return false;
  }
  return i1 == nullptr && i2 == nullptr;
}

inline static void listFreeAll(std::initializer_list<ListNode*> heads) {
  std::unordered_set<ListNode*> seen;
  for (ListNode* head : heads)
    for (ListNode* n = head; n != nullptr && seen.insert(n).second; n = n->next) {}
  for (ListNode* n : seen) delete n;
}

template <typename... Heads>
inline static void listFree(Heads*... heads) { listFreeAll({heads...}); }

