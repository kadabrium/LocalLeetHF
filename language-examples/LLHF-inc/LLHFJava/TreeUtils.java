package LLHFJava;

import java.util.LinkedList;
import java.util.Queue;
import java.util.Arrays;

public class TreeUtils {

public static String treeSerialize(TreeNode root) {
  if (root == null) return "[null]";
  Queue<TreeNode> q = new LinkedList<>();
  StringBuilder res = new StringBuilder().append('[');
  q.add(root); 
  while (q.size() != 0) {
    TreeNode curr = q.poll();
    if (curr == null) {
      res.append("null, ");
    }
    else {
      res.append(curr.val).append(", ");
      q.add(curr.left);
      q.add(curr.right);
    }
  }
  res.delete(res.length()-2, res.length()-1);
  return res.append(']').toString();
}

private static TreeNode newNode(String val) {
  return new TreeNode(Integer.parseInt(val));
}

private static boolean isNull(String valStr) {
  return valStr.equals("null") || valStr.equals("None");
}

public static TreeNode treeDeserialize(String input) { 
  if (input.isBlank() || input.isEmpty() || input.equals("[]")) return null;
  if (input.charAt(0) != '[' || input.charAt(input.length()-1) != ']')
    throw new IllegalArgumentException("Input must be enclosed in []");

  String[] valStrs = Arrays.stream(
    input.substring(1, input.length()-1)
    .split(","))
    .map((valStr) -> valStr.trim()).toArray(String[]::new);
  if (isNull(valStrs[0])) return null;

  Queue<TreeNode> q = new LinkedList<>();
  var root = newNode(valStrs[0]);
  q.add(root);

  int i = 1;
  while (!q.isEmpty()) {
    var curr = q.poll();
    if (i < valStrs.length && !isNull(valStrs[i])) {
        curr.left = newNode(valStrs[i]);
        q.add(curr.left);
    }
    if (i+1 < valStrs.length && !isNull(valStrs[i+1])) {
        curr.right = newNode(valStrs[i+1]);
        q.add(curr.right);
    }
    i += 2;
  }
  return root;
}

public static boolean treeEqual(TreeNode root1, TreeNode root2) {
  if (root1 == root2) return true;
  if ((root1 == null && root2 != null)
    || (root2 == null && root1 != null)) return false;

  return root1.val == root2.val && treeEqual(root1.left, root2.left) 
    && treeEqual(root1.right, root2.right);
}

  
}
