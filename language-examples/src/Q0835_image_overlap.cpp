#include <vector>
#include <utility>
#include <algorithm>
using std::vector; using std::pair;
class Solution0835 {
public:
    int largestOverlap(vector<vector<int>>& img1, vector<vector<int>>& img2) {
        int len = img1.size();
        vector<pair<int, int>> sources;
        for (int i = 0; i < len; i++) {
            for (int j = 0; j < len; j++) {
                if (img1[i][j] == 1) sources.emplace_back(i, j);
            }
        }
        int res = 0;
        // img1 can move +n~-n in both vertical and horizontal direction
        for (int i = -len; i <= len; i++) {
            for (int j = -len; j <= len; j++) {
                int currPosRes = 0;
                for (auto& onePos: sources) {
                    int shiftedI = onePos.first + i;
                    int shiftedJ = onePos.second + j;
                    if (shiftedI < 0 || shiftedJ < 0 
                      || shiftedI >= len || shiftedJ >= len) {
                        continue;
                    }
            
                    if (img2[shiftedI][shiftedJ] == 1) currPosRes++; 
                }
                res = std::max(res, currPosRes);
            }
        }
        return res;

    }
};