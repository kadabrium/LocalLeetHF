#pragma once
//#include <iostream>
#include <vector>
#include <string>
#include <type_traits>
#include <string_view>
#include <charconv>
#include <system_error>
#include <algorithm>

namespace {
inline static std::vector<std::string_view> a_splitInput(std::string_view input) {
  // trim outer [], split at comma not inside [] or "", then trim surrounding ws
  if (input[0] != '[' || input[input.size() - 1] != ']') 
    throw std::invalid_argument("Input must be enclosed in []");

  std::vector<std::string_view> vals;
  bool inStr = false; int inBrackets = 0; 
  bool escaped = false;
  size_t i = 1, j = 1;
  while (j < input.size()-1) {
    if (inStr) {
      if (input[j] == '"' && !escaped) inStr = false;
      else if (!escaped && input[j] == '\\') escaped = true;
      else escaped = false;
    }
    else if (input[j] == '"') inStr = true;
    else if (input[j] == '[') inBrackets++;
    else if (input[j] == ']') inBrackets--;
    else if (input[j] == ',' && !inStr && inBrackets == 0) {
      // trim ws
      size_t m = i, n = j - 1;
      while (m < n && std::isspace(input[m])) m++;
      while (n > m && std::isspace(input[n])) n--;
      vals.push_back(std::string_view(input.data() + m, 1+n-m));
      i = j + 1;
    }
    j++;
  }
  // last item
  if (i < j) {
    size_t m = i, n = j-1;
    while (m < n && std::isspace(input[m])) m++;
    while (n > m && std::isspace(input[n])) n--;
    vals.push_back(std::string_view(input.data() + m, 1+n-m));
  }

  return vals;
}

// trim outer ""
inline static std::string normalizeStr(std::string_view val) {
  if ((val[0] == '"' && val[val.size() - 1] == '"')
    || (val[0] == '\'' && val[val.size() - 1] == '\'')) {
    return std::string(val.data() + 1, val.size() - 2);
  } 
  else {
    throw std::invalid_argument("Input contains unquoted string");
  }
}

}

// for recursive handler in deserializeVal to detect nested vectors
template<typename T>
struct isVector : std::false_type {};
template<typename itemType> // specialize to any vector
struct isVector<std::vector<itemType>> : std::true_type {};

template <typename T> 
inline static std::vector<T> vecDeserialize(std::string input);// forward decl

template <typename T> // switch on outer vector's declared item type
inline static T deserializeVal(std::string_view val) {
  if (val.empty()) throw std::invalid_argument("Input contains empty items");

  if constexpr (isVector<T>::value) { // if T is a vector
    using itemType = typename T::value_type;
    return vecDeserialize<itemType>(std::string(val));
  }
  else if constexpr (std::is_same_v<T, std::string>) {
    return normalizeStr(val);
  }
  else if constexpr (std::is_same_v<T, char>) {
    auto text = normalizeStr(val);
    if (text.size() != 1) throw std::invalid_argument(
      "Input contains strings with more than one character");
    return text[0];
  }
  else if constexpr (std::is_same<T, bool>::value) {
    if (val == "true"  || val == "True")  return true;
    else if (val == "false" || val == "False") return false;
    else throw std::invalid_argument("Input contains non-boolean literals");
  }
  else if constexpr (std::is_floating_point_v<T> || std::is_integral_v<T>) {
    T num{};
    auto [end, error] = std::from_chars(val.data(), val.data()+val.size(), num);

    if (error != std::errc{} || end != val.data() + val.size())
      throw std::invalid_argument("Input contains invalid or out-of-range number");

    return num;
  }
  else static_assert(!sizeof(T), "Unsupported vector element type"); // dependent: Apple clang < 17 rejects static_assert(false)

}

template <typename T> 
inline static std::vector<T> vecDeserialize(std::string input) {
  if (input.size() == 0) 
    throw std::invalid_argument("Input is empty, use [] for an empty array");

  std::vector<std::string_view> valStrs = a_splitInput(input);
  std::vector<T> vals;
  for (auto val : valStrs) {
    vals.push_back(deserializeVal<T>(val));
  }
  return vals;
} 


template <typename T> 
inline static std::vector<std::vector<T>> vecVecDeserialize(std::string input) {
  return vecDeserialize<std::vector<T>>(input);
} 

template <typename T>
inline static std::string vecSerialize(std::vector<T> arr) {
  std::string res = "[";
  if constexpr (isVector<T>::value) {
    //res += "[";
    for (auto& row: arr) {
      res += vecSerialize(row) + ",";
    }
    if (!arr.empty()) res.pop_back(); // remove last comma
   // res += "]";

  }
  else if constexpr (std::is_same_v<T, std::string>) {
    for (auto& val: arr) {
      res += "\"" + val + "\",";
    }
    if (!arr.empty()) res.pop_back(); 
  }
  else if constexpr (std::is_same_v<T, char>) {
    for (auto& val: arr) {
      res += "'" + std::string(1, val) + "',";
    }
    if (!arr.empty()) res.pop_back(); 
  }
  else if constexpr (std::is_same_v<T, bool>) {
    for (bool val: arr) res += val ? "true," : "false,";
    if (!arr.empty()) res.pop_back();
  }
  else {
    for (auto val: arr) {
      res += std::to_string(val) + ",";
    }
    if (!arr.empty()) res.pop_back(); 
  }
  res += "]";
  return res;
}


template <typename T>
void nestedSort(std::vector<T>& vec) {
  if constexpr (isVector<T>::value) {
    for (auto& row: vec) {
      nestedSort(row);
    }
  }
  std::sort(vec.begin(), vec.end());

}

template <typename T>
inline static bool vecSortedEqual(std::vector<T>& first, std::vector<T>& second) {
  if (first.size() != second.size()) return false;

  nestedSort(first);
  nestedSort(second);

  return first == second;
  
}

// not nested
template <typename Exp, typename Out> 
inline static bool cArrEqual(std::vector<Exp> expected, Out* output, size_t outputSz) {
  if (expected.size() != outputSz) return false;
  if constexpr (std::is_same_v<Exp, std::string>) {
    for (size_t i = 0; i < outputSz; i++) {
      if (strcmp(expected[i].data(), output[i]) != 0) return false;
    }
    return true;
  }
  else {
    for (size_t i = 0; i < outputSz; i++) {
      if (expected[i] != output[i]) return false;
    }
    return true;
  }

}