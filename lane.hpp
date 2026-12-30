#pragma once
#include <array>
#include <cmath>
#include <algorithm>
namespace lane {
constexpr double aim=6.5;
constexpr double wheelbase=21.0/15.0; // 21 cm at 15 cm per course unit
struct Sample {double d,x;};
struct Edge {double a=0,b=0;int n=0;};
inline Edge fit(std::array<Sample,48> rows,int n){
    Edge e;
    for(int pass=0;pass<2;pass++){
        if(n<5||rows[n-1].d-rows[0].d<.79)return {};
        double sx=0,sy=0,xx=0,xy=0;
        for(int i=0;i<n;i++){
            auto [d,x]=rows[i];sx+=d;sy+=x;xx+=d*d;xy+=d*x;
        }
        e.b=(n*xy-sx*sy)/(n*xx-sx*sx);
        e.a=(sy-e.b*sx)/n;
        e.n=n;
        if(!pass){
            int keep=0;
            for(int i=0;i<n;i++)
                if(std::abs(rows[i].x-e.a-e.b*rows[i].d)<=.3)rows[keep++]=rows[i];
            n=keep;
        }
    }
    return e;
}
inline void detect(const unsigned char* pixels,double prior,Estimate& out){
    static const auto lut=[]{
        std::array<std::array<int,80>,48> table{};
        for(int i=0;i<48;i++)for(int j=0;j<80;j++){
            const double f=3.2+.1*i;
            int u=std::lround(320+340*((j-39.5)*.1)/f),v=std::lround(180+493/f);
            table[i][j]=(u<0||u>=640)?-1:4*(640*v+u);
        }
        return table;
    }();
    std::array<Sample,48> left{},right{};
    int nl=0,nr=0;
    for(int i=0;i<48;i++){
        int start=-1,white=0,runs=0;
        double l=-10,r=10;
        for(int j=0;j<=80;j++){
            int p=j<80?lut[i][j]:-1;
            if(p>=0&&299*pixels[p]+587*pixels[p+1]+114*pixels[p+2]>160000){
                white++;if(start<0)start=j;
            }else if(start>=0){
                double x=(start+j-80)*.05;
                if(x<prior)l=x;else r=std::min(r,x);
                start=-1;runs++;
            }
        }
        if(white>36||runs>3){out.skipped++;continue;}
        double d=3.2+i*.1-aim;
        if(l>-10)left[nl++]={d,l};
        if(r<10)right[nr++]={d,r};
    }
    auto l=fit(left,nl),r=fit(right,nr);
    if(l.n&&r.n&&std::abs(r.a-l.a-3.92)>1){
        if(std::abs(l.a+1.96-prior)>std::abs(r.a-1.96-prior))l={};else r={};
    }
    double offset=l.n&&r.n?(l.a+r.a)/2:l.n?l.a+1.96:r.n?r.a-1.96:0;
    out.steering=std::atan(2*wheelbase*std::sin(std::atan2(offset,aim))/aim);
    out.rows=l.n+r.n;out.offset=offset;out.left=l.a;out.right=r.a;
    out.lb=l.b;out.rb=r.b;out.nl=l.n;out.nr=r.n;
}
}
