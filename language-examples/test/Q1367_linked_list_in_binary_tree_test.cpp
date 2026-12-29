#include <gtest/gtest.h>
#include <LLHFCpp/ListNode.h>
#include <LLHFCpp/ListUtils.h>
#include <LLHFCpp/TreeNode.h>
#include <LLHFCpp/TreeUtils.h>
#include "../src/Q1367_linked_list_in_binary_tree.cpp"

class Solution1367Test : public ::testing::Test {
protected:
    Solution1367 solution;
    ListNode* head = nullptr;
    TreeNode* root = nullptr;
    void TearDown() override {
        listFree(head);
        treeFree(root);
    }
};

TEST_F(Solution1367Test, case0) {
    this->head = listDeserialize("[4,2,8]");
    this->root = treeDeserialize("[1,4,4,null,2,2,null,1,null,6,8,null,null,null,null,1,3]");
    bool output = solution.isSubPath(head, root);
    bool target = true;
    EXPECT_EQ(output, target);
}

TEST_F(Solution1367Test, case1) {
    this->head = listDeserialize("[1,4,2,6]");
    this->root = treeDeserialize("[1,4,4,null,2,2,null,1,null,6,8,null,null,null,null,1,3]");
    bool output = solution.isSubPath(head, root);
    bool target = true;
    EXPECT_EQ(output, target);
}

TEST_F(Solution1367Test, case2) {
    this->head = listDeserialize("[1,4,2,6,8]");
    this->root = treeDeserialize("[1,4,4,null,2,2,null,1,null,6,8,null,null,null,null,1,3]");
    bool output = solution.isSubPath(head, root);
    bool target = false;
    EXPECT_EQ(output, target);
}

TEST_F(Solution1367Test, case3) {
    this->head = listDeserialize("[10,1,3,7]");
    this->root = treeDeserialize("[10,5,15,3,7,13,18,1,null,2,null,4,null,6,null,14,null,17]");
    bool output = solution.isSubPath(head, root);
    bool target = false;
    EXPECT_EQ(output, target);
}

TEST_F(Solution1367Test, case4) {
    this->head = listDeserialize("[7,8,9]");
    this->root = treeDeserialize("[5,4,1,null,null,7,8,null,null,null,9]");
    bool output = solution.isSubPath(head, root);
    bool target = false;
    EXPECT_EQ(output, target);
}

TEST_F(Solution1367Test, case5) {
    this->head = listDeserialize("[20,21,22,23,24,25]");
    this->root = treeDeserialize("[10,15,20,12,16,18,22,8,13,17,19,21,23,7,9,11,14,24,25]");
    bool output = solution.isSubPath(head, root);
    bool target = false;
    EXPECT_EQ(output, target);
}

TEST_F(Solution1367Test, case6) {
    this->head = listDeserialize("[1,1,1,1,1]");
    this->root = treeDeserialize("[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]");
    bool output = solution.isSubPath(head, root);
    bool target = true;
    EXPECT_EQ(output, target);
}

TEST_F(Solution1367Test, case7) {
    this->head = listDeserialize("[1,2,3,4,5,6,7,8,9,10]");
    this->root = treeDeserialize("[1,2,3,4,5,6,7,8,9,10,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null]");
    bool output = solution.isSubPath(head, root);
    bool target = false;
    EXPECT_EQ(output, target);
}

