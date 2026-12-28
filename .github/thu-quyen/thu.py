"""python3 thu.py <phần>: dựng hệ thống rồi chạy một phần. Chỉ chạy trên runner."""
import sys
from chung import *
import phan_a, phan_b, phan_c, phan_d, phan_e, phan_f, phan_g

ten = sys.argv[1]
viec = {"a": phan_a.a, "cho15": phan_a.cho15, "b": phan_b.b, "c-api": phan_c.c_api, "c-dong": phan_c.c_dong, "c-man-chu": phan_c.c_man_chu, "d": phan_d.d, "e": phan_e.e, "f": phan_f.f, "g": phan_g.g}
dung_len(shop_b=ten == "f")
with ca(ten):
    if ten.startswith("c-man-") and ten != "c-man-chu":
        phan_c.c_man(f"{ten[-1]}/5")
    else:
        viec[ten]()
xong(ten)
