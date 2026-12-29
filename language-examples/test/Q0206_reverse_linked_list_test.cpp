#include <gtest/gtest.h>
#include <LLHFCpp/ListNode.h>
#include <LLHFCpp/ListUtils.h>
#include "../src/Q0206_reverse_linked_list.cpp"

class Solution0206Test : public ::testing::Test {
protected:
    Solution0206 solution;
    ListNode* head = nullptr;
    ListNode* output = nullptr;
    ListNode* target = nullptr;
    void TearDown() override {
        listFree(head, output, target);
    }
};

TEST_F(Solution0206Test, case0) {
    this->head = listDeserialize("[5000,-5000,0,1000,-1000]");
    this->output = solution.reverseList(head);
    this->target = listDeserialize("[-1000, 1000, 0, -5000, 5000]");
    EXPECT_TRUE(listEqual(output, target));
}

TEST_F(Solution0206Test, case1) {
    this->head = listDeserialize("[1,2,3,4,5]");
    this->output = solution.reverseList(head);
    this->target = listDeserialize("[5, 4, 3, 2, 1]");
    EXPECT_TRUE(listEqual(output, target));
}

TEST_F(Solution0206Test, case2) {
    this->head = listDeserialize("[]");
    this->output = solution.reverseList(head);
    this->target = nullptr;
    EXPECT_TRUE(listEqual(output, target));
}

TEST_F(Solution0206Test, case3) {
    this->head = listDeserialize("[1,2]");
    this->output = solution.reverseList(head);
    this->target = listDeserialize("[2, 1]");
    EXPECT_TRUE(listEqual(output, target));
}

TEST_F(Solution0206Test, case4) {
    this->head = listDeserialize("[1]");
    this->output = solution.reverseList(head);
    this->target = listDeserialize("[1]");
    EXPECT_TRUE(listEqual(output, target));
}

TEST_F(Solution0206Test, case5) {
    this->head = listDeserialize("[-1,-2,-3,-4,-5]");
    this->output = solution.reverseList(head);
    this->target = listDeserialize("[-5, -4, -3, -2, -1]");
    EXPECT_TRUE(listEqual(output, target));
}

