package LLHFJava;

import java.lang.reflect.Array;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.StringJoiner;

public class ArrayUtils {

  // ----------Deserialize ----------
  
  // split at commas not inside brackets or strings (unescaped quotes)
  private static List<String> splitInput(String input) {
    String text = Objects.requireNonNull(input, "input").trim();
    int last = text.length() - 1;
    if (last < 1 || text.charAt(0) != '[' || text.charAt(last) != ']')
      throw new IllegalArgumentException("Input must be enclosed in []");

    var vals = new ArrayList<String>();
    int i = 1; 
    int inBracket = 0; boolean inStr = false;
    boolean escaped = false; 
    for (int j = 1; j < last; j++) {
      char ch = text.charAt(j);
      // escaped quote within str is 2 chars in memory: \\ \" 
      // ( + any additional even num of preceding \\ )
      // opening quotes are never escaped
      if (inStr) {
        if (ch == '"' && !escaped) inStr = false;
        else if (!escaped && ch == '\\') escaped = true;
        else escaped = false;
      }
      else if (ch == '"') inStr = true;
      else if (ch == '[') inBracket++;
      else if (ch == ']') {
        if (--inBracket < 0) throw new IllegalArgumentException("Input contains unmatched brackets");
      }
      else if (ch == ',' && !inStr && inBracket == 0) {
        String val = text.substring(i, j).trim();
        if (val.isEmpty()) throw new IllegalArgumentException("Input contains empty items");
        vals.add(val);
        i = j + 1;
      }
    }
    String tail = text.substring(i, last).trim();
    if (!tail.isEmpty()) vals.add(tail);
    else if (!vals.isEmpty()) throw new IllegalArgumentException("Input contains a trailing empty item");
    return vals;
  }

  // escapable chars inside a nested quoted string (ie. inside an array of string when the
  // whole array is pasted as a string) have an extra level of escape.
  // when these strings are extracted as standalone strings, the general goal
  // is when the extracted string is printed to the console, there should be no 
  // unrendered escapable chars (ie. still in their slashed form).
  static String normalizeStrWithEscape(String val) {
    int last = val.length() - 1;
    if (last < 1 || (val.charAt(0) != '"' && val.charAt(0) != '\'') || val.charAt(last) != val.charAt(0))
      throw new IllegalArgumentException("Input contains an unquoted string");

    var text = new StringBuilder();
    for (int i = 1; i < last; i++) {
      char ch = val.charAt(i);
      // when a escaped-slash is found, indicating a doubly-escaped char,
      // append the inferred single escapable char in its standard source-literal representation
      // eg. to extract the string from this one-item string array pasted as a string:
      // "[\"cout\\n<<\\\"Hi\\\";\"]"
      // which is 15 chars when the outer brackets and quotes are removed (by splitInput):
      // c o u t \\ n < < \\ \" H i \\ \" ;
      // there should be 12 chars read into the string object: c o u t \n < < \" H i \" ;
      // This string also does not need to be pasted back to a source file; if it did, it would 
      // be identical to the input, ie. c o u t \\ n < < \\ \" H i \\ \" ;
      if (ch == '\\') {
        if (++i >= last) throw new IllegalArgumentException("Input contains an unfinished escape");
        switch (val.charAt(i)) {
          case '"': text.append('"'); break;
          case '\'': text.append('\''); break;
          case '\\': text.append('\\'); break;
          case '/': text.append('/'); break;
          case 'b': text.append('\b'); break;
          case 'f': text.append('\f'); break;
          case 'n': text.append('\n'); break;
          case 'r': text.append('\r'); break;
          case 't': text.append('\t'); break;
          case 'u':
            if (i + 4 >= last) throw new IllegalArgumentException("Unicode escape needs four hex digits");
            int code = 0;
            for (int digit = 1; digit <= 4; digit++) {
              int hex = Character.digit(val.charAt(i + digit), 16);
              if (hex < 0) throw new IllegalArgumentException("Invalid Unicode escape");
              code = code * 16 + hex;
            }
            text.append((char) code);
            i += 4;
            break;
          default: 
            throw new IllegalArgumentException("Invalid doubly-escaped character");
        }
      }
      else if (ch == val.charAt(0) || ch < 0x20) {
        throw new IllegalArgumentException("Unescaped quote or control character");
      }
      else text.append(ch);
    }
    return text.toString();
  }

  private static boolean isNull(String val) {
    return val.equals("null") || val.equals("None");
  }

  // Type handle for nested arraylist
  public abstract static class TypeRef<T> {
    final Type outerArrayType;
    protected TypeRef() {
      if (!(getClass().getGenericSuperclass() instanceof ParameterizedType p))
        throw new IllegalArgumentException("No type argument provided");
      outerArrayType = requireList(p.getActualTypeArguments()[0]);
    }

     // generic types must be List (always backed by ArrayList)
    protected TypeRef(Type type) { this.outerArrayType = requireList(type); }

    private static Type requireList(Type type) {
      if (type instanceof ParameterizedType p && p.getRawType() != List.class)
        throw new IllegalArgumentException("Unsupported generic type detected, expected List: "
          + type.getTypeName());
      return type;
    }
  }

  // returns a wrapped prim or string (type argument may be primitive)
  // also includes recursive handler for nested arrays or arraylists
  private static Object deserializeVal(String val, Type Tp) {
    if (val.isEmpty()) throw new IllegalArgumentException("Input contains empty items");
    
    // TypeRef validates the generic type
    if (Tp instanceof ParameterizedType)
      return arrayListDeserialize(val, new ArrayUtils.TypeRef<>(Tp){});

    if(!(Tp instanceof Class)) 
      throw new IllegalArgumentException("Unsupported array item type: " + Tp.getTypeName());
    Class<?> T = (Class<?>)Tp;

    if (T.isArray()) return arrayDeserialize(val, T);

    if (T == String.class) return normalizeStrWithEscape(val);
    if (T == Character.class || T == char.class) {
      String text = normalizeStrWithEscape(val);
      if (text.length() != 1) 
        throw new IllegalArgumentException("Input contains strings with more than one character");
      return text.charAt(0);
    }
    if (T == Boolean.class || T == boolean.class) {
      if (val.equals("true") || val.equals("True")) return true;
      if (val.equals("false") || val.equals("False")) return false;
      throw new IllegalArgumentException("Input contains a non-boolean literal");
    }
    if (T == Byte.class || T == byte.class) return Byte.parseByte(val);
    if (T == Short.class || T == short.class) return Short.parseShort(val);
    if (T == Integer.class || T == int.class) return Integer.parseInt(val);
    if (T == Long.class || T == long.class) return Long.parseLong(val);
    if (T == Float.class || T == float.class) {
      float num = Float.parseFloat(val);
      if (!Float.isFinite(num)) throw new IllegalArgumentException("Expected a finite float");
      return num;
    }
    if (T == Double.class || T == double.class) {
      double num = Double.parseDouble(val);
      if (!Double.isFinite(num)) throw new IllegalArgumentException("Expected a finite double");
      return num;
    }
    else throw new IllegalArgumentException("Unsupported array element type: " + T.getTypeName());
  }


  // call with int[].class, String[].class, int[][].class etc outer type
  public static <T> T arrayDeserialize(String input, Class<T> arrayType) {
    if (isNull(Objects.requireNonNull(input, "input").trim())) return null;
    Objects.requireNonNull(arrayType, "arrayType");
    if (!arrayType.isArray()) throw new IllegalArgumentException("Expected an array type");

    Class<?> itemType = arrayType.getComponentType();
    
    List<String> valStrs = splitInput(input);
    Object vals = Array.newInstance(itemType, valStrs.size());
    for (int i = 0; i < valStrs.size(); i++) {
      Array.set(vals, i, deserializeVal(valStrs.get(i), itemType));
    }
    return arrayType.cast(vals);
  }

  // call as arrayListDeserialize("...", new TypeRef</*outerArrayType*/>(){})
  @SuppressWarnings("unchecked")
  public static <T> T arrayListDeserialize(String input, TypeRef<T> outerArrayTypeRef) {
    if (!(outerArrayTypeRef.outerArrayType instanceof ParameterizedType))
      throw new IllegalArgumentException("Non-generic type detected, expected ArrayList");
    var arrayType = (ParameterizedType)outerArrayTypeRef.outerArrayType;

    Type itemType = arrayType.getActualTypeArguments()[0];

    List<String> valStrs = splitInput(input);
    var vals = new ArrayList<Object>(valStrs.size());
    for (String valStr : valStrs) vals.add(deserializeVal(valStr, itemType));

    return (T)vals;
  }


  // ---------- Serialize ----------

  static String quoteStr(String text) {
    return new StringBuilder().append('"').append(text).append('"').toString();
  }

  // reverse of normalizeStrWithEscape above.
  static String quoteStrWithEscape(String text) {
    var out = new StringBuilder().append('"');
    for (int i = 0; i < text.length(); i++) {
      char ch = text.charAt(i);
      switch (ch) {
        case '"': out.append("\\\""); break;
        case '\\': out.append("\\\\"); break;
        case '\b': out.append("\\b"); break;
        case '\f': out.append("\\f"); break;
        case '\n': out.append("\\n"); break;
        case '\r': out.append("\\r"); break;
        case '\t': out.append("\\t"); break;
        default:
          // Escaping surrogate code units also preserves isolated Java chars through UTF-8 files.
          if (ch < 0x20 || Character.isSurrogate(ch)) out.append(String.format("\\u%04x", (int) ch));
          else out.append(ch);
      }
    }
    return out.append('"').toString();
  }

  static String serializeVal(Object val) {
    if (val == null) return "null";
    if ((val instanceof Double && !Double.isFinite((Double) val)) ||
        (val instanceof Float && !Float.isFinite((Float) val)))
      throw new IllegalArgumentException("Expected a finite number");

    // recursive dispatch to nested arrays here
    if (val.getClass().isArray()) return arraySerialize(val);
    if (val instanceof List<?>) return arrayListSerialize((List<?>)val);

    if (val instanceof String || val instanceof Character) return quoteStrWithEscape(val.toString());
    else return val.toString();
  }

  
  public static String arrayListSerialize(List<?> vals) {
    if (vals == null) return "null";

    var out = new StringJoiner(", ", "[", "]");
    for (Object val : vals) {
      out.add(serializeVal(val)); 
    }
    return out.toString();
  }

  
  public static String arraySerialize(Object vals) {
    if (vals == null) return "null";
    if (!vals.getClass().isArray()) throw new IllegalArgumentException("Expected an array");

    var out = new StringJoiner(", ", "[", "]");
    for (int i = 0; i < Array.getLength(vals); i++) {
      out.add(serializeVal(Array.get(vals, i)));
    }
    return out.toString();
  }


  // ---------- Comparison ----------

  public static boolean arrayEqual(Object first, Object second) {
    if ((first != null && !first.getClass().isArray()) 
      || (second != null && !second.getClass().isArray()))
      throw new IllegalArgumentException("Expected arrays");

    return Objects.deepEquals(first, second);
  }

  public static boolean arrayListEqual(List<?> first, List<?> second) {
    if (first == second) return true;
    if (first == null || second == null 
      || first.size() != second.size()) return false;

    for (int i = 0; i < first.size(); i++) {
      Object a = first.get(i), b = second.get(i);
      if (a instanceof List<?> && b instanceof List<?>) {
        if (!arrayListEqual((List<?>) a, (List<?>) b)) return false;
      }
      else if (!Objects.deepEquals(a, b)) return false;
    }
    return true;
  }


  private static void arrayNestedSort(Object arr) {
    switch (arr) {
      case null -> {} // primitive unnested
      case int[] a -> Arrays.sort(a);
      case long[] a -> Arrays.sort(a);
      case double[] a -> Arrays.sort(a);
      case float[] a -> Arrays.sort(a);
      case short[] a -> Arrays.sort(a);
      case byte[] a -> Arrays.sort(a);
      case char[] a -> Arrays.sort(a);
      case boolean[] a -> {
        int falses = 0;
        for (boolean b : a) if (!b) falses++;
        Arrays.fill(a, 0, falses, false);
        Arrays.fill(a, falses, a.length, true);
      }
      // item is any object, include nested array
      case Object[] a -> {
        for (Object item : a) {
          if (item != null && item.getClass().isArray()) arrayNestedSort(item);
        }
        Arrays.sort(a, ArrayUtils::arrayNestedComp);
      }
      default -> throw new IllegalArgumentException("Expected array, got " + arr.getClass());
    }
  }

  
  @SuppressWarnings({"unchecked", "rawtypes"})
  private static int arrayNestedComp(Object x, Object y) {
    if (x == null || y == null) return x == y ? 0 : x == null ? -1 : 1;
    return switch (x) {
      case int[] a -> Arrays.compare(a, (int[]) y);
      case long[] a -> Arrays.compare(a, (long[]) y);
      case double[] a -> Arrays.compare(a, (double[]) y);
      case float[] a -> Arrays.compare(a, (float[]) y);
      case short[] a -> Arrays.compare(a, (short[]) y);
      case byte[] a -> Arrays.compare(a, (byte[]) y);
      case char[] a -> Arrays.compare(a, (char[]) y);
      case boolean[] a -> Arrays.compare(a, (boolean[]) y);
      
      case Object[] a -> {
        Object[] b = (Object[]) y;
        for (int i = 0; i < Math.min(a.length, b.length); i++) {
          int c = arrayNestedComp(a[i], b[i]);
          if (c != 0) yield c; // lexicographic compare
        }
        yield Integer.compare(a.length, b.length);
      }

      case Comparable c -> c.compareTo(y);

      default -> throw new IllegalArgumentException("Array items are not comparable: " + x.getClass());
    };
  }

  public static boolean arraySortedEqual(Object first, Object second) {
    arrayNestedSort(first);
    arrayNestedSort(second);
    return arrayEqual(first, second);
  }


  @SuppressWarnings({"unchecked", "rawtypes"})
  private static int arrayListComp(Object x, Object y) {
    if (x == null || y == null) return x == y ? 0 : x == null ? -1 : 1;

    if (x instanceof List<?> a && y instanceof List<?> b) {
      for (int i = 0; i < Math.min(a.size(), b.size()); i++) {
        int c = arrayListComp(a.get(i), b.get(i));
        if (c != 0) return c; 
      }
      return Integer.compare(a.size(), b.size());
    }
    else if (x instanceof Comparable c) { 
      return ((Comparable)c).compareTo(y); 
    }
    else throw new IllegalArgumentException("Array items are not comparable: " + x.getClass());
  }

  // copy while sorting, since input may contain immutable lists (List.of, asList, etc)
  private static List<Object> arrayListNestedSorted(List<?> arr) {
    var copy = new ArrayList<Object>(arr.size());
    for (Object item : arr) {
      copy.add(item instanceof List<?> row ? arrayListNestedSorted(row) : item);
    }
    copy.sort(ArrayUtils::arrayListComp);
    return copy;
  }

  public static boolean arrayListSortedEqual(List<?> arr1, List<?> arr2) {
    if (arr1 == null || arr2 == null) return arr1 == arr2;
    return arrayListEqual(arrayListNestedSorted(arr1), arrayListNestedSorted(arr2));
  }



}
