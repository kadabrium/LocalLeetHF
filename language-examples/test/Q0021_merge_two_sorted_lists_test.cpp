#include <gtest/gtest.h>
#include <LLHFCpp/ListNode.h>
#include <LLHFCpp/ListUtils.h>
#include "../src/Q0021_merge_two_sorted_lists.cpp"

class Solution0021Test : public ::testing::Test {
protected:
    Solution0021 solution;
    ListNode* list1 = nullptr;
    ListNode* list2 = nullptr;
    ListNode* output = nullptr;
    ListNode* target = nullptr;
    void TearDown() override {
        listFree(list1, list2, output, target);
    }
};

TEST_F(Solution0021Test, case0) {
    this->list1 = listDeserialize("[1,1,1]");
    this->list2 = listDeserialize("[1,1,1]");
    this->output = solution.mergeTwoLists(list1, list2);
    this->target = listDeserialize("[1, 1, 1, 1, 1, 1]");
    EXPECT_TRUE(listEqual(output, target));
}

TEST_F(Solution0021Test, case1) {
    this->list1 = listDeserialize("[10, 20, 30]");
    this->list2 = listDeserialize("[5, 15, 25, 35]");
    this->output = solution.mergeTwoLists(list1, list2);
    this->target = listDeserialize("[5, 10, 15, 20, 25, 30, 35]");
    EXPECT_TRUE(listEqual(output, target));
}

TEST_F(Solution0021Test, case2) {
    this->list1 = listDeserialize("[-1,0,2]");
    this->list2 = listDeserialize("[-2,-1,0]");
    this->output = solution.mergeTwoLists(list1, list2);
    this->target = listDeserialize("[-2, -1, -1, 0, 0, 2]");
    EXPECT_TRUE(listEqual(output, target));
}

TEST_F(Solution0021Test, case3) {
    this->list1 = listDeserialize("[1,3,5,7,9]");
    this->list2 = listDeserialize("[2,4,6,8,10]");
    this->output = solution.mergeTwoLists(list1, list2);
    this->target = listDeserialize("[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]");
    EXPECT_TRUE(listEqual(output, target));
}

TEST_F(Solution0021Test, case4) {
    this->list1 = listDeserialize("[10]");
    this->list2 = listDeserialize("[10]");
    this->output = solution.mergeTwoLists(list1, list2);
    this->target = listDeserialize("[10, 10]");
    EXPECT_TRUE(listEqual(output, target));
}

TEST_F(Solution0021Test, case5) {
    this->list1 = listDeserialize("[100]");
    this->list2 = listDeserialize("[50,75,100]");
    this->output = solution.mergeTwoLists(list1, list2);
    this->target = listDeserialize("[50, 75, 100, 100]");
    EXPECT_TRUE(listEqual(output, target));
}

TEST_F(Solution0021Test, case6) {
    this->list1 = listDeserialize("[-100,0,100]");
    this->list2 = listDeserialize("[-50,50]");
    this->output = solution.mergeTwoLists(list1, list2);
    this->target = listDeserialize("[-100, -50, 0, 50, 100]");
    EXPECT_TRUE(listEqual(output, target));
}

TEST_F(Solution0021Test, case7) {
    this->list1 = listDeserialize("[5]");
    this->list2 = listDeserialize("[4]");
    this->output = solution.mergeTwoLists(list1, list2);
    this->target = listDeserialize("[4, 5]");
    EXPECT_TRUE(listEqual(output, target));
}

