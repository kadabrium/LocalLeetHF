#include <gtest/gtest.h>
#include <vector>
#include <LLHFCpp/ArrayUtils.h>
#include "../src/Q0835_image_overlap.cpp"

class Solution0835Test : public ::testing::Test {
protected:
    Solution0835 solution;
};

TEST_F(Solution0835Test, case0) {
    std::vector<std::vector<int>> img1 = vecDeserialize<std::vector<int>>("[[1,1,0],[0,1,0],[0,1,0]]");
    std::vector<std::vector<int>> img2 = vecDeserialize<std::vector<int>>("[[0,0,0],[0,1,1],[0,0,1]]");
    int output = solution.largestOverlap(img1, img2);
    int target = 3;
    EXPECT_EQ(output, target);
}

TEST_F(Solution0835Test, case1) {
    std::vector<std::vector<int>> img1 = vecDeserialize<std::vector<int>>("[[1,0],[0,1]]");
    std::vector<std::vector<int>> img2 = vecDeserialize<std::vector<int>>("[[1,1],[1,1]]");
    int output = solution.largestOverlap(img1, img2);
    int target = 2;
    EXPECT_EQ(output, target);
}

TEST_F(Solution0835Test, case2) {
    std::vector<std::vector<int>> img1 = vecDeserialize<std::vector<int>>("[[1,1,1],[1,1,1],[1,1,1]]");
    std::vector<std::vector<int>> img2 = vecDeserialize<std::vector<int>>("[[0,1,0],[1,1,1],[0,1,0]]");
    int output = solution.largestOverlap(img1, img2);
    int target = 5;
    EXPECT_EQ(output, target);
}

TEST_F(Solution0835Test, case3) {
    std::vector<std::vector<int>> img1 = vecDeserialize<std::vector<int>>("[[1,1,1],[1,1,1],[1,1,1]]");
    std::vector<std::vector<int>> img2 = vecDeserialize<std::vector<int>>("[[0,0,0],[0,0,0],[0,0,0]]");
    int output = solution.largestOverlap(img1, img2);
    int target = 0;
    EXPECT_EQ(output, target);
}

TEST_F(Solution0835Test, case4) {
    std::vector<std::vector<int>> img1 = vecDeserialize<std::vector<int>>("[[1]]");
    std::vector<std::vector<int>> img2 = vecDeserialize<std::vector<int>>("[[1]]");
    int output = solution.largestOverlap(img1, img2);
    int target = 1;
    EXPECT_EQ(output, target);
}

TEST_F(Solution0835Test, case5) {
    std::vector<std::vector<int>> img1 = vecDeserialize<std::vector<int>>("[[1,1,1],[1,1,1],[1,1,1]]");
    std::vector<std::vector<int>> img2 = vecDeserialize<std::vector<int>>("[[1,1,1],[1,1,1],[1,1,1]]");
    int output = solution.largestOverlap(img1, img2);
    int target = 9;
    EXPECT_EQ(output, target);
}

TEST_F(Solution0835Test, case6) {
    std::vector<std::vector<int>> img1 = vecDeserialize<std::vector<int>>("[[1,1],[1,1]]");
    std::vector<std::vector<int>> img2 = vecDeserialize<std::vector<int>>("[[0,0],[0,0]]");
    int output = solution.largestOverlap(img1, img2);
    int target = 0;
    EXPECT_EQ(output, target);
}

TEST_F(Solution0835Test, case7) {
    std::vector<std::vector<int>> img1 = vecDeserialize<std::vector<int>>("[[0]]");
    std::vector<std::vector<int>> img2 = vecDeserialize<std::vector<int>>("[[0]]");
    int output = solution.largestOverlap(img1, img2);
    int target = 0;
    EXPECT_EQ(output, target);
}

