from LLHFPython.ListNode import ListNode

def list_deserialize(input: list) -> ListNode:
  if input is None or len(input) == 0:
    return None
  head: ListNode = None
  prev: ListNode = None
  for val in input:
    curr: ListNode = ListNode(val)
    if head is None: 
      head = curr
      prev = curr
    else: 
      prev.next = curr
      prev = curr
  return head

def list_serialize(head: ListNode) -> list:
  res = []
  while head is not None:
    res.append(head.val)
    head = head.next
  return res

def list_equal(head1: ListNode, head2: ListNode) -> bool:
  if head1 is head2:
    return True
  elif head1 is None or head2 is None:
    return False

  while head1 is not None and head2 is not None:
    if head1.val != head2.val:
      return False
  return head1 is None and head2 is None