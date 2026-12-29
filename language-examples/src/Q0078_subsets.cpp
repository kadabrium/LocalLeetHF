#include <vector>
using std::vector;

class Solution0078 {


public:
    vector<vector<int>> subsets(vector<int>& nums) {
        vector<vector<int>> res;
        vector<int> currPath;
        traverse(res, nums, currPath, 0);
        return res;
    }

private:
    void traverse(vector<vector<int>>& res, vector<int>& nums, 
              vector<int>& currPath, int numsI) {
        if(numsI >= nums.size()) {
            res.emplace_back(vector<int>(currPath));
            return;
        }
        currPath.push_back(nums[numsI]);
        traverse(res, nums, currPath, numsI + 1);
        currPath.pop_back();
        traverse(res, nums, currPath, numsI + 1);
    }
};