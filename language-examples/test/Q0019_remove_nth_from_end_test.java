//import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import LLHFJava.ListNode; 
import LLHFJava.ListUtils;

class Q0019_remove_nth_from_end_test {
  private Solution0019 solution;

  @BeforeEach
  void setUp() {
    solution = new Solution0019();
  }

  @Test
  void case0() {
    ListNode head = ListUtils.listDeserialize("[100,90,80,70,60]");
    int n = 3;
    ListNode output = solution.removeNthFromEnd(head, n);
    ListNode target = ListUtils.listDeserialize("[100, 90, 70, 60]");
    assertTrue(ListUtils.listEqual(output, target));
  }

  @Test
  void case1() {
    ListNode head = ListUtils.listDeserialize("[1,2]");
    int n = 1;
    ListNode output = solution.removeNthFromEnd(head, n);
    ListNode target = ListUtils.listDeserialize("[1]");
    assertTrue(ListUtils.listEqual(output, target));
  }

  @Test
  void case2() {
    ListNode head = ListUtils.listDeserialize("[5,4,3,2,1]");
    int n = 5;
    ListNode output = solution.removeNthFromEnd(head, n);
    ListNode target = ListUtils.listDeserialize("[4, 3, 2, 1]");
    assertTrue(ListUtils.listEqual(output, target));
  }

  @Test
  void case3() {
    ListNode head = ListUtils.listDeserialize("[1,2,3,4,5]");
    int n = 2;
    ListNode output = solution.removeNthFromEnd(head, n);
    ListNode target = ListUtils.listDeserialize("[1, 2, 3, 5]");
    assertTrue(ListUtils.listEqual(output, target));
  }

  @Test
  void case4() {
    ListNode head = ListUtils.listDeserialize("[1,2,3,4,5,6,7,8,9,10]");
    int n = 5;
    ListNode output = solution.removeNthFromEnd(head, n);
    ListNode target = ListUtils.listDeserialize("[1, 2, 3, 4, 5, 7, 8, 9, 10]");
    assertTrue(ListUtils.listEqual(output, target));
  }

  @Test
  void case5() {
    ListNode head = ListUtils.listDeserialize("[1]");
    int n = 1;
    ListNode output = solution.removeNthFromEnd(head, n);
    ListNode target = null;
    assertTrue(ListUtils.listEqual(output, target));
  }

  @Test
  void case6() {
    ListNode head = ListUtils.listDeserialize("[1,2,3]");
    int n = 3;
    ListNode output = solution.removeNthFromEnd(head, n);
    ListNode target = ListUtils.listDeserialize("[2, 3]");
    assertTrue(ListUtils.listEqual(output, target));
  }

  @Test
  void case7() {
    ListNode head = ListUtils.listDeserialize("[1,3,5,7,9,11,13,15,17,19,21,23,25,27,29,31,33,35,37,39,41,43,45,47,49,51,53,55,57,59]");
    int n = 15;
    ListNode output = solution.removeNthFromEnd(head, n);
    ListNode target = ListUtils.listDeserialize("[1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 33, 35, 37, 39, 41, 43, 45, 47, 49, 51, 53, 55, 57, 59]");
    assertTrue(ListUtils.listEqual(output, target));
  }


}