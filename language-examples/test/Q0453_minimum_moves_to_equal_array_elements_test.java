import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import LLHFJava.ArrayUtils;

class Q0453_minimum_moves_to_equal_array_elements_test {
  private Solution0453 solution;

  @BeforeEach
  void setUp() {
    solution = new Solution0453();
  }

  @Test
  void case0() {
    int[] nums = ArrayUtils.arrayDeserialize("[1000000000, -1000000000]", int[].class);
    int output = solution.minMoves(nums);
    int target = 2000000000;
    assertEquals(output, target);
  }

  @Test
  void case1() {
    int[] nums = ArrayUtils.arrayDeserialize("[1,2,100]", int[].class);
    int output = solution.minMoves(nums);
    int target = 100;
    assertEquals(output, target);
  }

  @Test
  void case2() {
    int[] nums = ArrayUtils.arrayDeserialize("[10,15,20]", int[].class);
    int output = solution.minMoves(nums);
    int target = 15;
    assertEquals(output, target);
  }

  @Test
  void case3() {
    int[] nums = ArrayUtils.arrayDeserialize("[1,1,1]", int[].class);
    int output = solution.minMoves(nums);
    int target = 0;
    assertEquals(output, target);
  }

  @Test
  void case4() {
    int[] nums = ArrayUtils.arrayDeserialize("[10,9,8,7,6,5,4,3,2,1]", int[].class);
    int output = solution.minMoves(nums);
    int target = 45;
    assertEquals(output, target);
  }

  @Test
  void case5() {
    int[] nums = ArrayUtils.arrayDeserialize("[1,3,5,7,9]", int[].class);
    int output = solution.minMoves(nums);
    int target = 20;
    assertEquals(output, target);
  }

  @Test
  void case6() {
    int[] nums = ArrayUtils.arrayDeserialize("[1,2,3,4,5,6,7,8,9,10]", int[].class);
    int output = solution.minMoves(nums);
    int target = 45;
    assertEquals(output, target);
  }

  @Test
  void case7() {
    int[] nums = ArrayUtils.arrayDeserialize("[1]", int[].class);
    int output = solution.minMoves(nums);
    int target = 0;
    assertEquals(output, target);
  }


}