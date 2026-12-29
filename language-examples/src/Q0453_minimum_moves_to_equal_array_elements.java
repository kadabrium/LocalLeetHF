class Solution0453 {
    int min = Integer.MAX_VALUE;
    
    public int minMoves(int[] nums) {
        int len = nums.length;
        for (int i = 0; i < len; i++) {
            min = nums[i] < min? nums[i]:min;
        }
        int res = 0;
        for (int i = 0; i < len; i++) {
            res += nums[i] - min;
        }
        return res;

    }
}