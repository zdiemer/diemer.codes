"""Every building in the Bay Area with its height, from Overture Maps' latest release (GeoParquet on S3), into a DuckDB file.

    python overture.py ov.db"""
import duckdb,time,urllib.request,re,sys
t=time.time()
x=urllib.request.urlopen('https://overturemaps-us-west-2.s3.amazonaws.com/?list-type=2&prefix=release/&delimiter=/',timeout=20).read().decode()
rel=sorted(re.findall(r'<Prefix>release/([^/<]+)/</Prefix>',x))[-1];print(rel,flush=True)
c=duckdb.connect(sys.argv[1]);c.execute("install httpfs;load httpfs;install spatial;load spatial;set s3_region='us-west-2';set threads=4;set memory_limit='3GB'")
c.execute(f"""create or replace table b as select height,num_floors,class,names.primary as name,sources[1].dataset as ds,ST_AsWKB(geometry) g from read_parquet('s3://overturemaps-us-west-2/release/{rel}/theme=buildings/type=building/*',hive_partitioning=1)
 where bbox.xmin>-122.80 and bbox.xmax<-121.72 and bbox.ymin>37.22 and bbox.ymax<38.14""")
print(c.execute("select ds,count(*),count(height),avg(height),count(num_floors) from b group by 1").fetchall(),round(time.time()-t))
