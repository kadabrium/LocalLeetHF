#include <gtest/gtest.h>
#include <vector>
#include <LLHFCpp/ArrayUtils.h>
#include "../src/Q0078_subsets.cpp"

class Solution0078Test : public ::testing::Test {
protected:
    Solution0078 solution;
};

TEST_F(Solution0078Test, case0) {
    std::vector<int> nums = vecDeserialize<int>("[6,1,5,2,4]");
    std::vector<std::vector<int>> output = solution.subsets(nums);
    std::vector<std::vector<int>> target = vecDeserialize<std::vector<int>>("[[], [4], [2], [2, 4], [5], [5, 4], [5, 2], [5, 2, 4], [1], [1, 4], [1, 2], [1, 2, 4], [1, 5], [1, 5, 4], [1, 5, 2], [1, 5, 2, 4], [6], [6, 4], [6, 2], [6, 2, 4], [6, 5], [6, 5, 4], [6, 5, 2], [6, 5, 2, 4], [6, 1], [6, 1, 4], [6, 1, 2], [6, 1, 2, 4], [6, 1, 5], [6, 1, 5, 4], [6, 1, 5, 2], [6, 1, 5, 2, 4]]");
    EXPECT_TRUE(vecSortedEqual(output, target));
}

TEST_F(Solution0078Test, case1) {
    std::vector<int> nums = vecDeserialize<int>("[-2,-1,0,1,2]");
    std::vector<std::vector<int>> output = solution.subsets(nums);
    std::vector<std::vector<int>> target = vecDeserialize<std::vector<int>>("[[], [2], [1], [1, 2], [0], [0, 2], [0, 1], [0, 1, 2], [-1], [-1, 2], [-1, 1], [-1, 1, 2], [-1, 0], [-1, 0, 2], [-1, 0, 1], [-1, 0, 1, 2], [-2], [-2, 2], [-2, 1], [-2, 1, 2], [-2, 0], [-2, 0, 2], [-2, 0, 1], [-2, 0, 1, 2], [-2, -1], [-2, -1, 2], [-2, -1, 1], [-2, -1, 1, 2], [-2, -1, 0], [-2, -1, 0, 2], [-2, -1, 0, 1], [-2, -1, 0, 1, 2]]");
    EXPECT_TRUE(vecSortedEqual(output, target));
}

TEST_F(Solution0078Test, case2) {
    std::vector<int> nums = vecDeserialize<int>("[-2,-3,-1,0]");
    std::vector<std::vector<int>> output = solution.subsets(nums);
    std::vector<std::vector<int>> target = vecDeserialize<std::vector<int>>("[[], [0], [-1], [-1, 0], [-3], [-3, 0], [-3, -1], [-3, -1, 0], [-2], [-2, 0], [-2, -1], [-2, -1, 0], [-2, -3], [-2, -3, 0], [-2, -3, -1], [-2, -3, -1, 0]]");
    EXPECT_TRUE(vecSortedEqual(output, target));
}

TEST_F(Solution0078Test, case3) {
    std::vector<int> nums = vecDeserialize<int>("[-2,-3,-1]");
    std::vector<std::vector<int>> output = solution.subsets(nums);
    std::vector<std::vector<int>> target = vecDeserialize<std::vector<int>>("[[], [-1], [-3], [-3, -1], [-2], [-2, -1], [-2, -3], [-2, -3, -1]]");
    EXPECT_TRUE(vecSortedEqual(output, target));
}

TEST_F(Solution0078Test, case4) {
    std::vector<int> nums = vecDeserialize<int>("[6,2,8,1,3]");
    std::vector<std::vector<int>> output = solution.subsets(nums);
    std::vector<std::vector<int>> target = vecDeserialize<std::vector<int>>("[[], [3], [1], [1, 3], [8], [8, 3], [8, 1], [8, 1, 3], [2], [2, 3], [2, 1], [2, 1, 3], [2, 8], [2, 8, 3], [2, 8, 1], [2, 8, 1, 3], [6], [6, 3], [6, 1], [6, 1, 3], [6, 8], [6, 8, 3], [6, 8, 1], [6, 8, 1, 3], [6, 2], [6, 2, 3], [6, 2, 1], [6, 2, 1, 3], [6, 2, 8], [6, 2, 8, 3], [6, 2, 8, 1], [6, 2, 8, 1, 3]]");
    EXPECT_TRUE(vecSortedEqual(output, target));
}

TEST_F(Solution0078Test, case5) {
    std::vector<int> nums = vecDeserialize<int>("[2,4,6,8,10]");
    std::vector<std::vector<int>> output = solution.subsets(nums);
    std::vector<std::vector<int>> target = vecDeserialize<std::vector<int>>("[[], [10], [8], [8, 10], [6], [6, 10], [6, 8], [6, 8, 10], [4], [4, 10], [4, 8], [4, 8, 10], [4, 6], [4, 6, 10], [4, 6, 8], [4, 6, 8, 10], [2], [2, 10], [2, 8], [2, 8, 10], [2, 6], [2, 6, 10], [2, 6, 8], [2, 6, 8, 10], [2, 4], [2, 4, 10], [2, 4, 8], [2, 4, 8, 10], [2, 4, 6], [2, 4, 6, 10], [2, 4, 6, 8], [2, 4, 6, 8, 10]]");
    EXPECT_TRUE(vecSortedEqual(output, target));
}

TEST_F(Solution0078Test, case6) {
    std::vector<int> nums = vecDeserialize<int>("[1,3,5,7,9]");
    std::vector<std::vector<int>> output = solution.subsets(nums);
    std::vector<std::vector<int>> target = vecDeserialize<std::vector<int>>("[[], [9], [7], [7, 9], [5], [5, 9], [5, 7], [5, 7, 9], [3], [3, 9], [3, 7], [3, 7, 9], [3, 5], [3, 5, 9], [3, 5, 7], [3, 5, 7, 9], [1], [1, 9], [1, 7], [1, 7, 9], [1, 5], [1, 5, 9], [1, 5, 7], [1, 5, 7, 9], [1, 3], [1, 3, 9], [1, 3, 7], [1, 3, 7, 9], [1, 3, 5], [1, 3, 5, 9], [1, 3, 5, 7], [1, 3, 5, 7, 9]]");
    EXPECT_TRUE(vecSortedEqual(output, target));
}

TEST_F(Solution0078Test, case7) {
    std::vector<int> nums = vecDeserialize<int>("[10]");
    std::vector<std::vector<int>> output = solution.subsets(nums);
    std::vector<std::vector<int>> target = vecDeserialize<std::vector<int>>("[[], [10]]");
    EXPECT_TRUE(vecSortedEqual(output, target));
}

