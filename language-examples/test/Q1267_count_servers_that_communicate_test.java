import static org.junit.jupiter.api.Assertions.assertEquals;
//import static org.junit.jupiter.api.Assertions.assertTrue;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import LLHFJava.ArrayUtils;

class Q1267_count_servers_that_communicate_test {
  private Solution1267 solution;

  @BeforeEach
  void setUp() {
    solution = new Solution1267();
  }

  @Test
  void case0() {
    int[][] grid = ArrayUtils.arrayDeserialize("[[1,1,1,0],[0,0,0,0],[1,1,1,0],[0,0,0,0]]", int[][].class);
    int output = solution.countServers(grid);
    int target = 6;
    assertEquals(output, target);
  }

  @Test
  void case1() {
    int[][] grid = ArrayUtils.arrayDeserialize("[[1,0],[1,1]]", int[][].class);
    int output = solution.countServers(grid);
    int target = 3;
    assertEquals(output, target);
  }

  @Test
  void case2() {
    int[][] grid = ArrayUtils.arrayDeserialize("[[1,1,0,0,0],[1,0,1,0,0],[0,0,0,1,1],[0,0,0,1,1]]", int[][].class);
    int output = solution.countServers(grid);
    int target = 8;
    assertEquals(output, target);
  }

  @Test
  void case3() {
    int[][] grid = ArrayUtils.arrayDeserialize("[[1,1,1,1],[1,1,1,1],[1,1,1,1]]", int[][].class);
    int output = solution.countServers(grid);
    int target = 12;
    assertEquals(output, target);
  }

  @Test
  void case4() {
    int[][] grid = ArrayUtils.arrayDeserialize("[[1,0,0,1],[0,0,0,0],[0,0,0,1],[1,0,0,0]]", int[][].class);
    int output = solution.countServers(grid);
    int target = 4;
    assertEquals(output, target);
  }

  @Test
  void case5() {
    int[][] grid = ArrayUtils.arrayDeserialize("[[1,0,1,0,1],[0,1,0,1,0],[1,0,1,0,1],[0,1,0,1,0],[1,0,1,0,1]]", int[][].class);
    int output = solution.countServers(grid);
    int target = 13;
    assertEquals(output, target);
  }

  @Test
  void case6() {
    int[][] grid = ArrayUtils.arrayDeserialize("[[1,0,1,0],[0,1,0,1],[1,0,1,0],[0,1,0,1]]", int[][].class);
    int output = solution.countServers(grid);
    int target = 8;
    assertEquals(output, target);
  }

  @Test
  void case7() {
    int[][] grid = ArrayUtils.arrayDeserialize("[[1,1,0,0,0],[0,0,1,1,0],[0,0,0,0,1]]", int[][].class);
    int output = solution.countServers(grid);
    int target = 4;
    assertEquals(output, target);
  }


}