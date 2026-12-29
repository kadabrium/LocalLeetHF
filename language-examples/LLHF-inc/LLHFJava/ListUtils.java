package LLHFJava;

import java.util.Arrays;

public class ListUtils {
  public static ListNode listDeserialize(String input) {
    if (input.isBlank() || input.isEmpty() 
      || input.equals("None") || input.equals("null")) return null;
    if (input.charAt(0) != '[' || input.charAt(input.length()-1) != ']')
      throw new IllegalArgumentException("Input must be enclosed in []");

    String[] nodeVals = Arrays.stream(
      input.substring(1, input.length()-1)
      .split(","))
      .map((valStr) -> valStr.trim()).toArray(String[]::new);

    var root = new ListNode(Integer.parseInt(nodeVals[0]));
    var it = root;
    for (int i = 1; i < nodeVals.length; i++) {
      it.next = new ListNode(Integer.parseInt(nodeVals[i]));
      it = it.next;
    }
    return root;
  }

  public static String listSerialize(ListNode root) {
    if (root == null) return "";
    var vals = new StringBuilder();
    for (var it = root; it != null; it = it.next) {
      vals.append(it.val);
      if (it.next != null) vals.append(", ");
    }
    return vals.toString();

  }

  public static boolean listEqual(ListNode root1, ListNode root2) {
    ListNode i1 = root1, i2 = root2;
    while (i1 != null && i2 != null) {
      if (i1.val == i2.val) {
        i1 = i1.next; i2 = i2.next;
      } 
      else return false;
    }
    return i1 == null && i2 == null;

  }
}
