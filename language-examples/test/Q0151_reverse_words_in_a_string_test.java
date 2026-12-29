import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class Q0151_reverse_words_in_a_string_test {
  private Solution0151 solution;

  @BeforeEach
  void setUp() {
    solution = new Solution0151();
  }

  @Test
  void case0() {
    String s = "the sky is blue";
    String output = solution.reverseWords(s);
    String target = "blue is sky the";
    assertEquals(output, target);
  }

  @Test
  void case1() {
    String s = "  hello world  ";
    String output = solution.reverseWords(s);
    String target = "world hello";
    assertEquals(output, target);
  }

  @Test
  void case2() {
    String s = "a good   example";
    String output = solution.reverseWords(s);
    String target = "example good a";
    assertEquals(output, target);
  }

  @Test
  void case3() {
    String s = "   multiple     spaces   between words   ";
    String output = solution.reverseWords(s);
    String target = "words between spaces multiple";
    assertEquals(output, target);
  }

  @Test
  void case4() {
    String s = "   complex   example    with    various    spacing    conditions   ";
    String output = solution.reverseWords(s);
    String target = "conditions spacing various with example complex";
    assertEquals(output, target);
  }

  @Test
  void case5() {
    String s = "   edge   cases    should    be    handled   correctly   ";
    String output = solution.reverseWords(s);
    String target = "correctly handled be should cases edge";
    assertEquals(output, target);
  }

  @Test
  void case6() {
    String s = "   one   two three    four     five six seven eight nine ten    ";
    String output = solution.reverseWords(s);
    String target = "ten nine eight seven six five four three two one";
    assertEquals(output, target);
  }

  @Test
  void case7() {
    String s = "    leading and trailing spaces    ";
    String output = solution.reverseWords(s);
    String target = "spaces trailing and leading";
    assertEquals(output, target);
  }


}