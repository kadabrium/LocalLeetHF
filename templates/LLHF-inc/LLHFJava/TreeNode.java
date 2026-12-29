package LLHFJava;

public class TreeNode {
  public int val = 0;
  public TreeNode left = null;
  public TreeNode right = null;
  public TreeNode() {}
  public TreeNode(int x) { val = x; }
  public TreeNode(int x, TreeNode left, TreeNode right) {
    this.val = x;
    this.right = right;
    this.left = left;
  }
}
