class Solution0151 {
    public String reverseWords(String s) {
        String[] split = s.trim().split("\\s+");
        String res = "";
        for (int i = split.length - 1; i > 0; i--) res += split[i] + " ";
        return res + split[0];
    }
}