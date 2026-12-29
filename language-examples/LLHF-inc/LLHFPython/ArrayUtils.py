
def nested_sort(arr: list):
  if arr is None or len(arr) == 0:
    return
  if type(arr[0]) is list:
    for row in arr:
      nested_sort(row)
  arr.sort()


def array_equal(arr1: list, arr2: list):
  if arr1 is arr2:
    return True
  elif arr1 is None or arr2 is None:
    return False
  elif len(arr1) != len(arr2):
    return False
  
  for i in range(len(arr1)):
    if type(arr1[i]) is list and type(arr2[i]) is list:
      if not array_equal(arr1[i], arr2[i]):
        return False
    elif arr1[i] != arr2[i]:
      return False
  return True


def array_sorted_equal(arr1: list, arr2: list):
  if arr1 is arr2:
    return True
  if arr1 is None or arr2 is None:
    return False
  if len(arr1) != len(arr2):
    return False
  nested_sort(arr1)
  nested_sort(arr2)
  return array_equal(arr1, arr2)
